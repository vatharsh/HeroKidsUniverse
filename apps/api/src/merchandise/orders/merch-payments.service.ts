import { BadRequestException, Injectable, Logger, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';

import { gstConfig, nextInvoiceNumber, splitInclusiveGst } from '../../common/gst';
import { checkoutSignatureValid, razorpayClient, razorpayErrorText } from '../../common/razorpay';
import { InfluencerCommission } from '../../influencers/influencer-commission.entity';
import { CouponType } from '../../influencers/influencer-coupon-code.entity';
import { InfluencersService } from '../../influencers/influencers.service';
import { MailService } from '../../mail/mail.service';
import { OrderFulfilmentService } from './order-fulfilment.service';
import { paymentReceiptEmail, refundIssuedEmail } from '../../mail/payment-receipt-email';
import { User } from '../../users/user.entity';
import { OrderStatusHistory } from '../order-status-history.entity';
import { OrderPaymentDetail, OrderPaymentTransactionType } from '../payments/order-payment-detail.entity';
import { OrderPaymentState, OrderPaymentSummary } from '../payments/order-payment-summary.entity';
import { OrderItemAttribute } from './order-item-attribute.entity';
import { OrderItemAttributeValue } from './order-item-attribute-value.entity';
import { OrderItem } from './order-item.entity';
import { CommerceOrderStatus, CommerceOrderType, Order } from './order.entity';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the admin Refund dialog shows (same shape as credit-pack refunds; a store order has no credits). */
export interface MerchRefundPreview {
  orderId: string;
  orderNumber: string;
  paymentId: string | null;
  refundable: boolean;
  reason: string | null;
  paid: number;
  alreadyRefunded: number;
  maxRefund: number;
  granted: { credits: number; refreshes: number; slots: number };
  unused: { credits: number; refreshes: number; slots: number };
  suggestedAmount: number;
}

/**
 * Paying for store orders with Razorpay, and refunding them.
 *
 * Checkout makes the order "pending payment" and a Razorpay order for its total. It becomes paid when
 * the parent's browser comes back with a signed payment, or when Razorpay's payment.captured webhook
 * arrives — whichever is first; the other finds it already paid. Paying issues the GST invoice (when
 * on), records the coupon's commission, and emails the receipt. Refunds (admin button or Razorpay
 * dashboard) are recorded once per Razorpay refund id.
 */
@Injectable()
export class MerchPaymentsService {
  private readonly logger = new Logger(MerchPaymentsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly influencersService: InfluencersService,
    @Optional() private readonly mail?: MailService,
    @Optional() private readonly fulfilment?: OrderFulfilmentService,
  ) {}

  /** A Razorpay order for a pending store order's total; remembered on the order's payment row. */
  async startPayment(manager: EntityManager, order: Order): Promise<{ razorpayOrderId: string; amount: number; currency: string; keyId: string }> {
    const amount = Number(order.totalAmount);
    let rzp: { id: string };
    try {
      rzp = (await razorpayClient().orders.create({
        amount: Math.round(amount * 100),
        currency: 'INR',
        receipt: order.orderNumber,
        notes: { kind: 'merch', orderId: order.id, userId: order.userId },
      })) as unknown as { id: string };
    } catch (err) {
      throw new BadRequestException(`Could not start the payment: ${razorpayErrorText(err)}`);
    }
    await manager.update(
      OrderPaymentDetail,
      { orderId: order.id, transactionType: OrderPaymentTransactionType.Payment },
      { providerReference: rzp.id, rawResponseJson: { razorpayOrderId: rzp.id } },
    );
    return { razorpayOrderId: rzp.id, amount, currency: 'INR', keyId: process.env.RAZORPAY_KEY_ID ?? '' };
  }

  /** The parent's browser after paying: checks Razorpay's signature and the amount, then marks the order paid. */
  async verify(userId: string, orderId: string, body: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) {
    const order = await this.dataSource.getRepository(Order).findOne({ where: { id: orderId, userId, isDeleted: false } });
    if (!order) throw new NotFoundException('Order not found');
    if (!checkoutSignatureValid(body.razorpayOrderId, body.razorpayPaymentId, body.razorpaySignature)) {
      throw new UnauthorizedException('Invalid payment signature');
    }
    const payment = await this.paymentRow(this.dataSource.manager, orderId);
    if (payment?.providerReference !== body.razorpayOrderId) throw new BadRequestException('This payment is for a different order');
    await this.markPaid(orderId, body.razorpayPaymentId, Number(order.totalAmount) * 100, 'checkout');
    return { paid: true };
  }

  /** Razorpay webhook payment.captured / order.paid. Returns false when the payment isn't for a store order. */
  async paidFromWebhook(razorpayOrderId: string, razorpayPaymentId: string, amountPaise?: number): Promise<boolean> {
    const payment = await this.dataSource.getRepository(OrderPaymentDetail).findOne({
      where: { providerReference: razorpayOrderId, transactionType: OrderPaymentTransactionType.Payment },
    });
    if (!payment) return false;
    try {
      await this.markPaid(payment.orderId, razorpayPaymentId, amountPaise, 'webhook');
    } catch (err) {
      // Already logged for a manual check. Answering with an error would only make Razorpay retry for a day
      // and then switch the webhook off.
      if (!(err instanceof BadRequestException)) throw err;
    }
    return true;
  }

  /** A free order (a coupon covered everything): paid straight away, no Razorpay. */
  async markFree(orderId: string) {
    await this.markPaid(orderId, null, 0, 'free');
  }

  /**
   * Pending → paid, once. Issues the GST invoice when invoicing is on, then (after saving) records the
   * coupon's commission or usage and emails the receipt.
   */
  async markPaid(orderId: string, razorpayPaymentId: string | null, amountPaise: number | undefined, via: 'checkout' | 'webhook' | 'free') {
    const paid = await this.dataSource.transaction(async (m) => {
      const order = await m.findOne(Order, { where: { id: orderId }, lock: { mode: 'pessimistic_write' } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status !== CommerceOrderStatus.PendingPayment) return null; // already paid (other path) or cancelled
      const total = Number(order.totalAmount);
      if (amountPaise !== undefined && via !== 'free' && Math.round(Number(amountPaise)) !== Math.round(total * 100)) {
        this.logger.error(`Order ${order.orderNumber}: paid ${amountPaise} paise but the order is ₹${total} — NOT marked paid, check manually`);
        throw new BadRequestException('The amount paid does not match the order');
      }

      const gst = await gstConfig(m);
      const split = gst.enabled && total > 0 ? splitInclusiveGst(total, gst.ratePct, gst.state, order.shippingState) : null;
      if (split) {
        order.invoiceNumber = await nextInvoiceNumber(m, gst.prefix, order.isSandbox);
        order.supplierGstin = gst.gstin;
        order.placeOfSupply = split.placeOfSupply;
        order.gstRate = gst.ratePct;
        order.taxableAmount = split.taxable;
        order.cgstAmount = split.cgst;
        order.sgstAmount = split.sgst;
        order.igstAmount = split.igst;
        order.taxAmount = split.tax;
      }
      order.status = CommerceOrderStatus.Paid;
      await m.save(Order, order);
      await m.update(OrderPaymentSummary, { orderId }, {
        paymentStatus: OrderPaymentState.Paid,
        totalPaidAmount: total,
        outstandingAmount: 0,
        paymentMethodSummary: via === 'free' ? 'FREE (coupon)' : 'RAZORPAY',
      });
      await m.update(
        OrderPaymentDetail,
        { orderId, transactionType: OrderPaymentTransactionType.Payment },
        { transactionId: razorpayPaymentId, status: 'success', ...(via === 'free' ? { paymentProvider: 'free' } : {}) },
      );
      await m.save(OrderStatusHistory, m.create(OrderStatusHistory, {
        orderId,
        oldStatus: CommerceOrderStatus.PendingPayment,
        newStatus: CommerceOrderStatus.Paid,
        note: via === 'free' ? 'Free order (coupon covered the total)' : `Payment received via Razorpay (${razorpayPaymentId})${via === 'webhook' ? ' — confirmed by Razorpay' : ''}`,
        changedByUserId: null,
      }));
      return { order, split, gst };
    });
    if (!paid) return;

    await this.recordCoupon(paid.order, paid.gst.ratePct).catch((err: unknown) =>
      this.logger.error(`Coupon bookkeeping failed for ${paid.order.orderNumber}: ${err instanceof Error ? err.message : String(err)}`));
    await this.sendReceipt(paid.order, paid.split, paid.gst.gstin).catch((err: unknown) =>
      this.logger.warn(`Receipt email for ${paid.order.orderNumber} failed: ${err instanceof Error ? err.message : String(err)}`));
    await this.fulfilment?.notifyNewPaidOrder(paid.order).catch((err: unknown) =>
      this.logger.warn(`New-order alert for ${paid.order.orderNumber} failed: ${err instanceof Error ? err.message : String(err)}`));
    this.logger.log(`Store order ${paid.order.orderNumber} paid (₹${paid.order.totalAmount}, ${via})`);
  }

  // ── Refunds ─────────────────────────────────────────────────────────────────

  async refundPreview(orderId: string): Promise<MerchRefundPreview> {
    const order = await this.dataSource.getRepository(Order).findOne({ where: { id: orderId, isDeleted: false } });
    if (!order) throw new NotFoundException('Order not found');
    const payment = await this.paymentRow(this.dataSource.manager, orderId);
    const summary = await this.dataSource.getRepository(OrderPaymentSummary).findOne({ where: { orderId } });
    const paymentId = payment?.transactionId ?? null;
    const paid = Number(summary?.totalPaidAmount ?? 0);
    const alreadyRefunded = Number(summary?.totalRefundedAmount ?? 0);
    const maxRefund = round2(Math.max(0, paid - alreadyRefunded));
    const isRealPayment = !!paymentId && /^pay_[A-Za-z0-9]{10,}$/.test(paymentId);
    const none = { credits: 0, refreshes: 0, slots: 0 };
    return {
      orderId,
      orderNumber: order.orderNumber,
      paymentId,
      refundable: isRealPayment && maxRefund > 0,
      reason: order.status === CommerceOrderStatus.PendingPayment ? 'This order was never paid.'
        : !isRealPayment ? 'This order has no Razorpay payment (a free or test order), so there is nothing to refund.'
        : maxRefund <= 0 ? 'This order has already been refunded in full.' : null,
      paid,
      alreadyRefunded,
      maxRefund,
      granted: none,
      unused: none,
      suggestedAmount: maxRefund,
    };
  }

  /** Admin button: refund through Razorpay (full or part), then record it here. */
  async refund(orderId: string, amount: number, adminId: string | null, note?: string) {
    const p = await this.refundPreview(orderId);
    if (!p.refundable) throw new BadRequestException(p.reason ?? 'This order cannot be refunded');
    const value = round2(Number(amount));
    if (!(value > 0) || value > p.maxRefund) throw new BadRequestException(`Refund must be more than ₹0 and at most ₹${p.maxRefund}`);
    let refund: { id: string; amount: number };
    try {
      refund = (await razorpayClient().payments.refund(p.paymentId!, {
        amount: Math.round(value * 100),
        speed: 'normal',
        notes: { orderNumber: p.orderNumber, by: 'admin' },
      })) as unknown as { id: string; amount: number };
    } catch (err) {
      const msg = razorpayErrorText(err);
      this.logger.warn(`Razorpay refund failed for ${p.orderNumber}: ${msg}`);
      throw new BadRequestException(`Razorpay refused the refund: ${msg}`);
    }
    const applied = await this.applyRefund(p.paymentId!, refund.id, refund.amount / 100, { adminId, note });
    return applied ?? { applied: false };
  }

  /** Razorpay webhook refund.created / refund.processed. Returns false when the payment isn't a store order's. */
  async refundFromWebhook(paymentId: string, refundId: string, amount: number): Promise<boolean> {
    const payment = await this.dataSource.getRepository(OrderPaymentDetail).findOne({
      where: { transactionId: paymentId, transactionType: OrderPaymentTransactionType.Payment },
    });
    if (!payment) return false;
    await this.applyRefund(paymentId, refundId, amount, { source: 'webhook' });
    return true;
  }

  /** Records one Razorpay refund (once per refund id): payment row, totals, status, parent's email. */
  private async applyRefund(paymentId: string, refundId: string, amount: number, opts: { adminId?: string | null; note?: string; source?: string }) {
    const result = await this.dataSource.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [paymentId]);
      const seen = await m.findOne(OrderPaymentDetail, { where: { providerReference: refundId } });
      if (seen) return null;
      const payment = await m.findOne(OrderPaymentDetail, { where: { transactionId: paymentId, transactionType: OrderPaymentTransactionType.Payment } });
      if (!payment) throw new NotFoundException('No store order for this payment');
      const order = await m.findOneOrFail(Order, { where: { id: payment.orderId } });
      const summary = await m.findOneOrFail(OrderPaymentSummary, { where: { orderId: order.id } });

      const refunded = round2(Number(summary.totalRefundedAmount) + amount);
      const full = refunded >= Number(summary.totalPaidAmount) - 0.009;
      await m.save(OrderPaymentDetail, m.create(OrderPaymentDetail, {
        orderId: order.id,
        paymentSummaryId: summary.id,
        transactionType: full ? OrderPaymentTransactionType.Refund : OrderPaymentTransactionType.PartialRefund,
        paymentProvider: 'razorpay',
        paymentMethod: payment.paymentMethod,
        transactionId: refundId,
        providerReference: refundId,
        amount,
        currency: 'INR',
        status: 'success',
        rawResponseJson: { paymentId, by: opts.source ?? 'admin', note: opts.note ?? null },
      }));
      summary.totalRefundedAmount = refunded;
      summary.paymentStatus = full ? OrderPaymentState.Refunded : OrderPaymentState.PartiallyRefunded;
      await m.save(OrderPaymentSummary, summary);

      const oldStatus = order.status;
      if (full) {
        order.status = CommerceOrderStatus.Refunded;
        await m.save(Order, order);
      }
      await m.save(OrderStatusHistory, m.create(OrderStatusHistory, {
        orderId: order.id,
        oldStatus,
        newStatus: order.status,
        note: `${full ? 'Refunded' : 'Part refund'} ₹${amount} via Razorpay (${refundId})${opts.source === 'webhook' ? ' — from the Razorpay dashboard' : ''}${opts.note ? ` — ${opts.note}` : ''}`,
        changedByUserId: opts.adminId ?? null,
      }));
      return { order, full, amount };
    });
    if (!result) return null;

    if (result.full) {
      await this.influencersService.reverseCommissionForOrder(result.order.id).catch((err: unknown) =>
        this.logger.warn(`Commission reversal for ${result.order.orderNumber} failed: ${err instanceof Error ? err.message : String(err)}`));
    }
    const user = await this.dataSource.getRepository(User).findOne({ where: { id: result.order.userId } });
    if (this.mail && user?.email) {
      void this.mail.send(refundIssuedEmail({
        to: user.email,
        parentName: user.name || 'there',
        orderNumber: result.order.orderNumber,
        amount: result.amount,
        takenBack: 'nothing',
        orderId: result.order.id,
      })).catch((err: unknown) => this.logger.warn(`Refund email failed: ${err instanceof Error ? err.message : String(err)}`));
    }
    this.logger.log(`Store order ${result.order.orderNumber}: refund ${refundId} of ₹${result.amount} applied${result.full ? ' (full)' : ''}`);
    return { applied: true, full: result.full, amount: result.amount };
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private paymentRow(m: EntityManager, orderId: string) {
    return m.findOne(OrderPaymentDetail, { where: { orderId, transactionType: OrderPaymentTransactionType.Payment } });
  }

  /** Coupon on a paid order: an influencer's coupon earns commission (on the pre-GST value); ours just counts a use. */
  private async recordCoupon(order: Order, gstRatePct: number) {
    if (!order.couponCodeId) return;
    if (order.influencerId && order.couponType !== CouponType.Platform) {
      const total = Number(order.totalAmount);
      await this.influencersService.createCommissionForOrder({
        influencerId: order.influencerId,
        couponCodeId: order.couponCodeId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        userId: order.userId,
        subtotalAmount: Number(order.subtotalAmount),
        orderTotal: total,
        discountAmount: Number(order.discountAmount),
        shippingAmount: Number(order.shippingAmount),
        taxAmount: Number(order.taxAmount),
        taxIncluded: round2(total - (total * 100) / (100 + gstRatePct)),
      });
      const commission = await this.dataSource.getRepository(InfluencerCommission).findOne({ where: { orderId: order.id } });
      if (commission) {
        await this.dataSource.getRepository(Order).update(order.id, {
          influencerCommissionRate: Number(commission.commissionRate),
          influencerCommissionAmount: Number(commission.commissionAmount),
        });
      }
    } else {
      await this.influencersService.recordCouponUsageForOrder(order.couponCodeId, order.userId, order.id);
    }
  }

  private async sendReceipt(order: Order, split: ReturnType<typeof splitInclusiveGst> | null, gstin: string) {
    if (!this.mail) return;
    const user = await this.dataSource.getRepository(User).findOne({ where: { id: order.userId } });
    const to = user?.email ?? order.customerEmail;
    if (!to) return;
    const items = await this.dataSource.getRepository(OrderItem).find({ where: { orderId: order.id, isDeleted: false }, order: { createdAt: 'ASC' } });
    const lines = await Promise.all(items.map(async (item) => [`${item.productNameSnapshot}${await this.optionsText(item.id)} × ${item.quantity}`, Number(item.totalPrice)] as [string, number]));
    const physical = order.orderType !== CommerceOrderType.Digital;
    await this.mail.send(paymentReceiptEmail({
      to,
      parentName: user?.name || order.customerName || 'there',
      orderId: order.id,
      orderNumber: order.orderNumber,
      lines,
      intro: physical ? "We've got your order — we'll email you when it's on its way." : 'Your downloads are ready in My Orders.',
      subtotal: Number(order.subtotalAmount),
      discount: Number(order.discountAmount),
      couponCode: order.couponCode,
      total: Number(order.totalAmount),
      paidAt: new Date(),
      gst: split && order.invoiceNumber
        ? { invoiceNumber: order.invoiceNumber, gstin, rate: Number(order.gstRate), taxable: split.taxable, cgst: split.cgst, sgst: split.sgst, igst: split.igst }
        : null,
    }));
  }

  /** " (7-8Y · Purple · Front + Back)" — the options a parent picked for an item. */
  private async optionsText(orderItemId: string): Promise<string> {
    const attrs = await this.dataSource.getRepository(OrderItemAttribute).find({ where: { orderItemId, isDeleted: false }, order: { createdAt: 'ASC' } });
    if (!attrs.length) return '';
    const values = await this.dataSource.getRepository(OrderItemAttributeValue).find({ where: { orderItemAttributeId: In(attrs.map((a) => a.id)), isDeleted: false } });
    const labels = attrs.flatMap((a) => values.filter((v) => v.orderItemAttributeId === a.id).map((v) => v.attributeLabelSnapshot));
    return labels.length ? ` (${labels.join(' · ')})` : '';
  }
}
