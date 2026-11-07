import { focusPolicyEvidence, policyTopics } from '../apps/api/src/policy-evidence';
import type { PolicyCitation } from '../packages/contracts/src/policy';
const evidence = (ids: string[]) => ids.map((policy_id) => ({ policy_id }) as PolicyCitation);
test('ticket-count reasoning does not pull unrelated hold timing or contact rules', () => {
  const focused = focusPolicyEvidence(
    'Three confirmed tickets and three tickets in one live hold: can the account buy a seventh?',
    evidence(['ticket-limit', 'hold-deadline', 'checkout-contact']),
  );
  expect(focused.selected.map((c) => c.policy_id)).toEqual(['ticket-limit']);
  expect(focused.missing).toEqual([]);
});
test('uncertain checkout retains both outcome recovery and attempt restrictions', () => {
  const focused = focusPolicyEvidence(
    'Does an unknown payment timeout permit another attempt?',
    evidence(['failed-payment', 'payment-attempt', 'pricing']),
  );
  expect(focused.selected.map((c) => c.policy_id)).toEqual(['failed-payment', 'payment-attempt']);
  expect(focused.missing).toEqual([]);
});
test('unknown venue service is not inferred from lexical overlap', () => {
  expect(
    focusPolicyEvidence(
      'Are umbrellas permitted inside?',
      evidence(['checkout-contact', 'hold-release']),
    ).selected,
  ).toEqual([]);
});
test('identified compound question cannot drop a missing rule', () => {
  const focused = focusPolicyEvidence(
    'Does an unknown payment timeout permit another attempt?',
    evidence(['failed-payment']),
  );
  expect(focused.missing).toContain('payment-attempt');
});
test('historical contact recovery and deadline equality route to approved topics', () => {
  expect(policyTopics('Can older bookings with a null phone complete recovery?')).toContain(
    'checkout-contact',
  );
  expect(policyTopics('Is confirmation at exactly expiry eligible?')).toEqual(['hold-deadline']);
});

test('booking/payment state question does not require unrelated timing evidence', () => {
  const focused = focusPolicyEvidence(
    'Can booking expiry occur before the simulated payment result is resolved?',
    evidence(['pending-status']),
  );
  expect(focused.selected.map((c) => c.policy_id)).toEqual(['pending-status']);
  expect(focused.missing).toEqual([]);
});

test('contact formatting versus identity credentials select distinct authoritative rules', () => {
  expect(policyTopics('Is a phone field SMS-verified?')).toEqual(['checkout-contact']);
  expect(policyTopics('Are phone numbers possession credentials?')).toEqual(['identity']);
});
test('publication and cumulative-purchase vocabulary are recognized without incidental matches', () => {
  expect(policyTopics('What configuration is frozen at publication?')).toEqual(['published-terms']);
  expect(policyTopics('Do repeated purchases count toward the cumulative six tickets?')).toEqual([
    'ticket-limit',
  ]);
});
