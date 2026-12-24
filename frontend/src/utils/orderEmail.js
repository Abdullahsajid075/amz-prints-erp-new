/** Same stages and defaults as api/_lib/lib/orderEmail.js, which does the sending. */
export const EMAIL_STAGE_OPTIONS = [
  'Order Received', 'Designing', 'Proof Approval', 'Printing', 'Ready for Delivery', 'Delivered', 'Cancelled',
];
export const DEFAULT_EMAIL_STAGES = ['Order Received', 'Proof Approval', 'Ready for Delivery', 'Delivered'];

/** Text for staff when the server is about to email the customer, or ''. */
export function emailNoticeText(savedOrder) {
  const notice = savedOrder?.emailNotice;
  return notice?.to ? `"${notice.stage}" email goes to ${notice.to} in one minute` : '';
}
