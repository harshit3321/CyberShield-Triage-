import assert from 'node:assert/strict';
import { test } from 'node:test';
import { t } from '../public/locale.js';
import { recommendedStep } from '../public/response-guidance.js';
import { playbooks } from '../src/catalog.js';

test('bundled solution steps are available in both site languages', () => {
  for (const playbook of Object.values(playbooks)) {
    for (const [index, step] of playbook.steps.entries()) {
      const draft = { focusStep: index + 1 };
      const english = recommendedStep(playbook, draft);
      const hindi = recommendedStep(playbook, draft, value => t(value, 'hi'));
      assert.ok(english.endsWith(step));
      assert.notEqual(t(step, 'hi'), step);
      assert.match(hindi, /चरण/);
      assert.ok(hindi.endsWith(t(step, 'hi')));
    }
    assert.equal(recommendedStep(playbook, { focusStep: 999 }), recommendedStep(playbook));
  }
  assert.equal(recommendedStep(undefined), null);
});
