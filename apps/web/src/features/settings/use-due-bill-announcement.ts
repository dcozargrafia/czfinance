import { useEffect, useRef } from 'react';
import { useCheckDueBills } from './webhooks-api';

/**
 * Tells the user's own automation when a bill falls due, once per open. The mutation state must
 * stay out of the dependencies: `isPending` returning to false is itself a change, so the effect
 * would post again on every result.
 */
export function useDueBillAnnouncement(enabled: boolean) {
  const { mutate: checkDueBills } = useCheckDueBills();
  const announced = useRef(false);
  useEffect(() => {
    if (!enabled || announced.current) return;
    announced.current = true;
    checkDueBills();
  }, [enabled, checkDueBills]);
}
