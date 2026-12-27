export function recommendedStep(playbook, draft, translate = value => value) {
  const steps = playbook?.steps ?? [];
  const focus = draft?.focusStep;
  const number = Number.isInteger(focus) && focus >= 1 && focus <= steps.length ? focus : 1;
  if (!steps[number - 1]) return null;
  return playbook.id + ' / ' + translate('Step') + ' ' + number + ' - ' + translate(steps[number - 1]);
}
