import type { PolicyCitation } from '../../../packages/contracts/src/policy';

// Conservative topic routing narrows already-retrieved, approved public evidence.
// These are vocabulary hints, never sources of numeric/business rules. Unknown
// topics stay local. Missing prerequisites never justify a partial model context.
export function policyTopics(question: string): string[] {
  const q = question.toLowerCase();
  const topics = new Set<string>();
  const add = (id: string, match: boolean) => {
    if (match) topics.add(id);
  };
  const credentialQuestion =
    /ownership|owner-only|record identifier|booking identifier|booking reference|possession credential|login.*credential|administrator.*endpoint|another account/.test(
      q,
    );
  const late =
    /late|after.*(?:expir|releas)|(?:expir|releas).*later/.test(q) &&
    /success|succeed|compensat|reacquire|regain|late payment/.test(q);
  const uncertain =
    /timeout|unknown|uncertain/.test(q) && /payment|checkout|outcome|attempt/.test(q);
  add('late-payment', late || /compensat/.test(q));
  add('failed-payment', uncertain || /definitive.*fail|payment fail|failed payment/.test(q));
  add(
    'payment-attempt',
    uncertain ||
      /payment attempt|another payment|second payment|real money|bank account|charge.*(?:bank|card)|refresh.*(?:payment|checkout)|checkout.*(?:deadline|extend)|(?:demo|simulat).*payment.*charge/.test(
        q,
      ),
  );
  add(
    'hold-deadline',
    /deadline|expir|duration|how long|minutes?|extend|sales clos/.test(q) &&
      !late &&
      !/booking expir.*payment/.test(q),
  );
  add(
    'pending-status',
    /pending|payment and booking|booking.*payment.*separate|booking expir.*payment|payment.*confirm.*(?:expir|booking)/.test(
      q,
    ),
  );
  add(
    'ticket-limit',
    /ticket.*limit|ticket.*maximum|maximum.*ticket|seventh|nonterminal|cumulative|six tickets|repeated purchases|sessions.*tickets|confirmed tickets?.*(?:hold|tickets?)|(?:two|multiple).*?(?:devices|sessions|hold)|account.*(?:confirmed ticket|hold.*ticket)/.test(
      q,
    ),
  );
  add(
    'selection',
    /mixed|mix.*tier|two sections|two.*tiers|combine.*(?:seat|tier|section)|seated.*standing|selected.*(?:seat|set)|remaining.*allocat|competitor.*seat|tier.*seat|standing.*quantity|numbered seat|adjacent/.test(
      q,
    ),
  );
  add('checkout-contact', /phone|contact.*requir/.test(q) && !credentialQuestion);
  add(
    'contact-snapshot',
    /reviewed profile|profile.*cop|profile.*(?:edit|version|stale)|(?:name|email|contact).*snapshot|(?:name|email).*chang|which (?:name|email).*booking|outdated profile/.test(
      q,
    ),
  );
  add('pricing', /price|paise|inr|fees?|total|currency/.test(q));
  add('hold-release', /releas|cancel/.test(q) && !late);
  add(
    'published-terms',
    /publish|publicat|venue.*(?:edit|layout|address)|(?:seat identifiers|seat ids|capacit)/.test(q),
  );
  add('identity', credentialQuestion || /permission/.test(q));
  add('event-discovery', /categor|promot|sponsor|draft|public.*catalog/.test(q));
  add(
    'policy-coverage',
    /policy help|policy assistant|policy passages|(?:commercial|venue).*terms.*(?:suppl|description)|what.*polic.*(?:cover|support)/.test(
      q,
    ),
  );
  return [...topics];
}
export function focusPolicyEvidence(question: string, evidence: PolicyCitation[]) {
  const topics = policyTopics(question);
  const selected = evidence.filter((c) => topics.includes(c.policy_id));
  // The router does not fetch new evidence or switch snapshots. An identified
  // compound question with a missing topic must not silently drop that branch.
  const missing = topics.filter((id) => !selected.some((c) => c.policy_id === id));
  return { topics, selected, missing };
}
