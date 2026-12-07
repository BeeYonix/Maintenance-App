import { resolveWorkflowSettings, systemWorkflowDefaults } from '@maintenance/shared';

describe('resolveWorkflowSettings', () => {
  it('uses system defaults when organization and site settings are absent', () => {
    expect(resolveWorkflowSettings(null, null)).toEqual(systemWorkflowDefaults);
  });

  it('resolves site override, then organization value, then system default per setting', () => {
    const settings = resolveWorkflowSettings(
      { requirePhoto: true, acceptTimeoutSeconds: null },
      { requirePhoto: false, acceptTimeoutSeconds: 90, crossSiteFallback: true },
    );
    expect(settings.requirePhoto).toBe(true);
    expect(settings.acceptTimeoutSeconds).toBe(90);
    expect(settings.crossSiteFallback).toBe(true);
    expect(settings.requireSupervisorClose).toBe(systemWorkflowDefaults.requireSupervisorClose);
  });
});
