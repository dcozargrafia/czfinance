/**
 * Whether a due row's date may be marked as announced. Only a row every active hook received is
 * marked: with no active hook, with every call failed, or with some call failed, marking it would
 * exclude that due date from the check forever and the reminder would never reach the hook that
 * failed. With no hook nothing is marked, so the row fires once a hook exists. Bills and recurring
 * transfers share the rule.
 *
 * The next check retries the whole row, including the hooks that did succeed. That repeats the
 * delivery, not the event: `X-DQFinance-Delivery` carries the same id (`billDeliveryId`, or
 * `recurringTransferDeliveryId` for a transfer), so a receiver that dedups drops the second copy.
 */
export const isAnnounced = (received: number, hooks: number): boolean => hooks > 0 && received === hooks;
