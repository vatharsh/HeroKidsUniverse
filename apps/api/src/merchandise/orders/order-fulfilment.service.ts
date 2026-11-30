import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { DataSource, In } from 'typeorm';

import { PlatformSetting } from '../../admin/platform-setting.entity';
import type { MailMessage } from '../../mail/mail.service';
import { MailService } from '../../mail/mail.service';
import { webPublicUrl } from '../../mail/story-ready-email';
import { User } from '../../users/user.entity';
import { OrderStatusHistory } from '../order-status-history.entity';
import { OrderItemAttribute } from './order-item-attribute.entity';
import { OrderItemAttributeValue } from './order-item-attribute-value.entity';
import { OrderItem } from './order-item.entity';
import { CommerceOrderStatus, CommerceOrderType, Order } from './order.entity';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Statuses from which an order can be handed to the print partner. */
const READY_FOR_PARTNER = [CommerceOrderStatus.Paid, CommerceOrderStatus.Processing, CommerceOrderStatus.PrintFileGenerated, CommerceOrderStatus.SentToPrint];

interface ItemForPartner {
  name: string;
  quantity: number;
  options: Array<[string, string]>;
  printFileUrl: string | null;
  previewUrl: string | null;
}

/**
 * Getting a paid store order to the customer. For now a person does it: the admin sends the print partner
 * an email (or copies it) with the address, the items and their print files, then moves the order along
 * — "shipped" with tracking and "delivered" each email the parent.
 */
@Injectable()
export class OrderFulfilmentService {
  private readonly logger = new Logger(OrderFulfilmentService.name);

  constructor(
    private readonly dataSource: DataSource,
    @Optional() private readonly mail?: MailService,
  ) {}

  /** The partner email for an order, to preview or copy — and the partner address from settings. */
  async partnerEmail(orderId: string): Promise<MailMessage & { defaultTo: string }> {
    const order = await this.dataSource.getRepository(Order).findOne({ where: { id: orderId, isDeleted: false } });
    if (!order) throw new NotFoundException('Order not found');
    const items = await this.itemsFor(order.id);
    const defaultTo = await this.setting('PRINT_PARTNER_EMAIL');
    return { ...buildPartnerEmail(order, items, defaultTo), defaultTo };
  }

  /** Emails the order to the print partner and moves it to "sent to print". */
  async sendToPartner(orderId: string, to: string | undefined, adminId: string | null, note?: string) {
    const order = await this.dataSource.getRepository(Order).findOne({ where: { id: orderId, isDeleted: false } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.orderType === CommerceOrderType.Digital || order.orderType === CommerceOrderType.CreditPurchase) {
      throw new BadRequestException('Only orders with physical items go to the print partner');
    }
    if (!READY_FOR_PARTNER.includes(order.status)) throw new BadRequestException(`An order that is "${order.status.replace(/_/g, ' ')}" can't be sent to print`);
    const recipient = (to?.trim() || (await this.setting('PRINT_PARTNER_EMAIL'))).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) throw new BadRequestException('Add the print partner\'s email (Admin → Settings → Print partner email) or type one in');
    if (!this.mail) throw new BadRequestException('Email is not set up on this server');

    const message = buildPartnerEmail(order, await this.itemsFor(order.id), recipient, note);
    await this.mail.send({ ...message, to: recipient });

    const oldStatus = order.status;
    order.status = CommerceOrderStatus.SentToPrint;
    await this.dataSource.getRepository(Order).save(order);
    await this.dataSource.getRepository(OrderStatusHistory).save(this.dataSource.getRepository(OrderStatusHistory).create({
      orderId: order.id,
      oldStatus,
      newStatus: CommerceOrderStatus.SentToPrint,
      note: `Sent to print partner (${recipient})${note ? ` — ${note}` : ''}`,
      changedByUserId: adminId,
    }));
    return { sentTo: recipient };
  }

  /** To us, when a physical order is paid: it's waiting to be sent to the partner. */
  async notifyNewPaidOrder(order: Order) {
    if (!this.mail || order.orderType === CommerceOrderType.Digital || order.orderType === CommerceOrderType.CreditPurchase) return;
    const to = (await this.setting('ALERT_EMAIL')) || 'support@herokidsuniverse.com';
    const items = await this.itemsFor(order.id);
    const lines = items.map((i) => `• ${i.name} × ${i.quantity}${i.options.length ? ` (${i.options.map((o) => o[1]).join(' · ')})` : ''}`);
    const link = `${webPublicUrl()}/admin/orders`;
    await this.mail.send({
      to,
      subject: `${order.isSandbox ? '[TEST] ' : ''}New store order ${order.orderNumber} — send to print partner`,
      text: `New paid order ${order.orderNumber} (₹${Number(order.totalAmount)}), for ${order.shippingName ?? order.customerName ?? 'a parent'} in ${order.shippingCity ?? '—'}.\n\n${lines.join('\n')}\n\nOpen it in Admin → Orders and press "Send to print partner": ${link}`,
      html: `<p>New paid order <strong>${esc(order.orderNumber)}</strong> (₹${Number(order.totalAmount)}), for ${esc(order.shippingName ?? order.customerName ?? 'a parent')} in ${esc(order.shippingCity ?? '—')}.</p><p>${lines.map(esc).join('<br>')}</p><p>Open it in <a href="${link}">Admin → Orders</a> and press <strong>Send to print partner</strong>.</p>`,
    });
  }

  /** To the parent when their order ships (with tracking) or is delivered. */
  async notifyCustomer(orderId: string, status: CommerceOrderStatus) {
    if (!this.mail || (status !== CommerceOrderStatus.Shipped && status !== CommerceOrderStatus.Delivered)) return;
    const order = await this.dataSource.getRepository(Order).findOne({ where: { id: orderId } });
    if (!order) return;
    const user = await this.dataSource.getRepository(User).findOne({ where: { id: order.userId } });
    const to = user?.email ?? order.customerEmail;
    if (!to) return;
    const name = user?.name || order.customerName || 'there';
    const link = `${webPublicUrl()}/dashboard/orders/${order.id}`;
    const shipped = status === CommerceOrderStatus.Shipped;
    const tracking = shipped && (order.trackingNumber || order.trackingUrl)
      ? `Tracking: ${order.trackingNumber ?? ''}${order.trackingUrl ? ` ${order.trackingUrl}` : ''}`.trim()
      : '';
    const headline = shipped ? 'Your HeroKids order is on its way! 🚚' : 'Your HeroKids order has arrived 🎉';
    const body = shipped
      ? `Good news, ${name} — order ${order.orderNumber} has shipped.`
      : `Order ${order.orderNumber} has been delivered. We hope your hero loves it!`;
    await this.mail.send({
      to,
      subject: `${headline} — ${order.orderNumber}`,
      text: `${body}\n${tracking ? `\n${tracking}\n` : ''}\nSee your order: ${link}\n\nQuestions? support@herokidsuniverse.com\nHeroKids Universe`,
      html: `<!doctype html><html><body style="margin:0;background:#f6f3ff;font-family:Arial,Helvetica,sans-serif;color:#1e1b4b">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td style="font-size:20px;font-weight:bold;color:#6d28d9">HeroKids Universe</td></tr>
<tr><td style="padding-top:14px;font-size:15px;line-height:22px">${esc(body)}</td></tr>
${tracking ? `<tr><td style="padding-top:12px;font-size:14px">${order.trackingUrl ? `<a href="${esc(order.trackingUrl)}" style="color:#6d28d9;font-weight:bold">Track your parcel</a>` : ''}${order.trackingNumber ? ` · Tracking no. <strong>${esc(order.trackingNumber)}</strong>` : ''}</td></tr>` : ''}
<tr><td align="center" style="padding:22px 0 8px"><a href="${link}" style="display:inline-block;background:#6d28d9;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 24px;border-radius:999px">See your order</a></td></tr>
<tr><td style="font-size:12px;line-height:18px;color:#6b7280">Questions? Reply to support@herokidsuniverse.com.</td></tr>
</table></td></tr></table></body></html>`,
    });
  }

  private async itemsFor(orderId: string): Promise<ItemForPartner[]> {
    const items = await this.dataSource.getRepository(OrderItem).find({ where: { orderId, isDeleted: false }, order: { createdAt: 'ASC' } });
    if (!items.length) return [];
    const attrs = await this.dataSource.getRepository(OrderItemAttribute).find({ where: { orderItemId: In(items.map((i) => i.id)), isDeleted: false }, order: { createdAt: 'ASC' } });
    const values = attrs.length
      ? await this.dataSource.getRepository(OrderItemAttributeValue).find({ where: { orderItemAttributeId: In(attrs.map((a) => a.id)), isDeleted: false } })
      : [];
    return items.map((item) => ({
      name: item.productNameSnapshot,
      quantity: item.quantity,
      options: attrs
        .filter((a) => a.orderItemId === item.id)
        .map((a) => [a.attributeNameSnapshot, values.filter((v) => v.orderItemAttributeId === a.id).map((v) => v.attributeLabelSnapshot).join(', ')] as [string, string]),
      printFileUrl: absolute(item.printFileUrl),
      previewUrl: absolute(item.previewUrl),
    }));
  }

  private async setting(key: string): Promise<string> {
    const row = await this.dataSource.getRepository(PlatformSetting).findOne({ where: { key } });
    return row?.value?.trim() ?? '';
  }
}

/** Local uploads are stored as /api/upload/files/… — a partner needs a full link. */
function absolute(url: string | null): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  const api = (process.env.API_PUBLIC_URL ?? 'http://localhost:3000/api').replace(/\/+$/, '').replace(/\/api$/i, '');
  return `${api}${url.startsWith('/') ? '' : '/'}${url}`;
}

/** What the print partner needs: where it goes, what to print, and the files — nothing about payment. */
export function buildPartnerEmail(order: Order, items: ItemForPartner[], to: string, note?: string): MailMessage {
  const address = [
    order.shippingName,
    order.shippingAddressLine1,
    order.shippingAddressLine2,
    [order.shippingCity, order.shippingState, order.shippingPincode].filter(Boolean).join(', '),
    order.shippingCountry,
  ].filter((l): l is string => !!l && !!l.trim());
  const phone = order.shippingPhone ?? order.customerPhone;
  const itemText = items.map((i, n) => [
    `${n + 1}. ${i.name} — quantity ${i.quantity}`,
    ...i.options.map(([k, v]) => `   ${k}: ${v}`),
    `   Print file: ${i.printFileUrl ?? '(none — check with HeroKids)'}`,
    ...(i.previewUrl && i.previewUrl !== i.printFileUrl ? [`   Artwork preview: ${i.previewUrl}`] : []),
  ].join('\n')).join('\n\n');

  const text = `Hello,\n\nPlease print and ship this HeroKids Universe order.\n\nOrder: ${order.orderNumber}\n\nSHIP TO\n${address.join('\n')}${phone ? `\nPhone: ${phone}` : ''}\n\nITEMS\n${itemText}${note ? `\n\nNOTE\n${note}` : ''}\n\nPlease reply with the courier and tracking number once it ships.\n\nThank you,\nHeroKids Universe · support@herokidsuniverse.com`;

  const itemHtml = items.map((i) => `<tr><td style="padding:12px 0;border-top:1px solid #eee;vertical-align:top">
${i.previewUrl ? `<img src="${esc(i.previewUrl)}" alt="" width="72" style="float:right;margin-left:12px;border-radius:8px;background:#f3f4f6">` : ''}
<strong>${esc(i.name)}</strong> — quantity <strong>${i.quantity}</strong><br>
${i.options.map(([k, v]) => `${esc(k)}: <strong>${esc(v)}</strong>`).join('<br>')}
<br>${i.printFileUrl ? `<a href="${esc(i.printFileUrl)}" style="color:#6d28d9;font-weight:bold">Download print file</a>` : 'Print file: (none — check with HeroKids)'}
</td></tr>`).join('');

  return {
    to,
    subject: `Print order ${order.orderNumber}${order.isSandbox ? ' [TEST — do not print]' : ''} — ${items.reduce((n, i) => n + i.quantity, 0)} item(s) to ${order.shippingCity ?? 'customer'}`,
    text,
    html: `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#1e1b4b;max-width:600px">
<p>Hello,</p><p>Please print and ship this HeroKids Universe order.</p>
<p><strong>Order:</strong> ${esc(order.orderNumber)}</p>
<p><strong>Ship to</strong><br>${address.map(esc).join('<br>')}${phone ? `<br>Phone: ${esc(phone)}` : ''}</p>
<table width="100%" cellpadding="0" cellspacing="0">${itemHtml}</table>
${note ? `<p><strong>Note:</strong> ${esc(note)}</p>` : ''}
<p>Please reply with the courier and tracking number once it ships.</p>
<p>Thank you,<br>HeroKids Universe · support@herokidsuniverse.com</p></body></html>`,
  };
}
