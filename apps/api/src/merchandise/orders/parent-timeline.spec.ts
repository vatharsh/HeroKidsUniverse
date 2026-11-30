import { parentTimeline } from './order-v2.service';

describe('parentTimeline', () => {
  const h = (newStatus: string, note: string) => ({ newStatus, note });
  it('hides the waiting-for-payment step and our payment ids once paid', () => {
    const out = parentTimeline('paid', [
      h('pending_payment', 'Order placed — waiting for payment'),
      h('paid', 'Payment received via Razorpay (pay_U6JziMm2tjBtyp) — confirmed by Razorpay'),
      h('paid', 'Part refund ₹100 via Razorpay (rfnd_U6K0YJZmCiA4SD) — goodwill, late delivery'),
    ]);
    expect(out.map((x) => x.note)).toEqual(['Payment received', 'Part refund ₹100']);
    expect(out.map((x) => x.newStatus)).toEqual(['paid', 'part_refund']);
  });
  it('still shows the pending step while the order is unpaid', () => {
    expect(parentTimeline('pending_payment', [h('pending_payment', 'Order placed — waiting for payment')])).toHaveLength(1);
  });
});
