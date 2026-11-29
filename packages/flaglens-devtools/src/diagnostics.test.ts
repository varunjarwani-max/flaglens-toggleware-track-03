import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBayesianVerdict,
  evaluateExperimentDiagnostics,
  normalizeExperimentResults,
} from './diagnostics';
import type { DiagnosticsInput } from './types';

function createHealthyInput(): DiagnosticsInput {
  return {
    apiUrl: 'http://localhost:8000/api/v1/',
    eventsApiUrl: 'http://localhost:8000/api/',
    enableEvents: true,
    currentIdentifier: 'vis_9f2a4c8b1d0e',
    observedIdentifiers: ['vis_9f2a4c8b1d0e'],
    hasDefaultFlagHandler: true,
    defaultFlagsCount: 4,
    expectedMultivariateFlags: ['checkout_cta_layout'],
    flags: {
      checkout_cta_layout: {
        enabled: true,
        value: 'variant_trust_bar',
        variant: 'variant_trust_bar',
        experiment: {
          id: 1,
          name: 'Checkout CTA Layout Experiment',
          inExperiment: true,
        },
      },
    },
    events: [
      {
        kind: 'exposure',
        eventName: '$flag_exposure',
        featureName: 'checkout_cta_layout',
        identifier: 'vis_9f2a4c8b1d0e',
      },
      {
        kind: 'conversion',
        eventName: 'checkout_completed',
        identifier: 'vis_9f2a4c8b1d0e',
      },
    ],
  };
}

test('all 5 Experiment Doctor checks pass on healthy self-hosted Flagsmith wiring', () => {
  const report = evaluateExperimentDiagnostics(createHealthyInput());
  assert.equal(report.overallStatus, 'pass');
  assert.equal(report.passedCount, 5);
  assert.equal(report.failedCount, 0);
  assert.equal(report.warningCount, 0);
  assert.equal(report.checks.length, 5);
});

test('Check 1 detects unstable visitor ID rotating across reloads or calls', () => {
  const input = createHealthyInput();
  input.observedIdentifiers = ['vis_9f2a4c8b1d0e', 'vis_rotated_7721a'];
  input.currentIdentifier = 'vis_rotated_7721a';

  const report = evaluateExperimentDiagnostics(input);
  const check = report.checks.find((c) => c.id === 'visitor-id-stability');
  assert.ok(check);
  assert.equal(check.status, 'fail');
  assert.match(check.summary, /rotated 2 times/i);
  assert.match(check.fixSnippet, /localStorage/);
});

test('Check 2 detects missing variant key on multivariate experiment flag', () => {
  const input = createHealthyInput();
  input.flags.checkout_cta_layout = {
    enabled: true,
    value: 'variant_trust_bar',
    variant: '',
    experiment: {
      id: 1,
      name: 'Checkout CTA Layout Experiment',
      inExperiment: true,
    },
  };

  const report = evaluateExperimentDiagnostics(input);
  const check = report.checks.find((c) => c.id === 'variant-key-presence');
  assert.ok(check);
  assert.equal(check.status, 'fail');
  assert.match(check.summary, /checkout_cta_layout/);
  assert.match(check.detail, /0 exposures/i);
});

test('Check 3 detects localhost API without explicit local eventsApiUrl override', () => {
  const input = createHealthyInput();
  input.eventsApiUrl = null;

  const report = evaluateExperimentDiagnostics(input);
  const check = report.checks.find((c) => c.id === 'self-hosted-events-url');
  assert.ok(check);
  assert.equal(check.status, 'fail');
  assert.match(check.summary, /eventsApiUrl was not overridden/i);
  assert.match(check.fixSnippet, /http:\/\/localhost:8000\/api\//);
});

test('Check 4 detects identifier mismatch between exposure and trackEvent conversion', () => {
  const input = createHealthyInput();
  input.events = [
    {
      kind: 'exposure',
      eventName: '$flag_exposure',
      featureName: 'checkout_cta_layout',
      identifier: 'vis_9f2a4c8b1d0e',
    },
    {
      kind: 'conversion',
      eventName: 'checkout_completed',
      identifier: 'order_session_different_99',
    },
  ];

  const report = evaluateExperimentDiagnostics(input);
  const check = report.checks.find((c) => c.id === 'identifier-alignment');
  assert.ok(check);
  assert.equal(check.status, 'fail');
  assert.match(check.summary, /Identifier mismatch/i);
});

test('Check 5 detects missing default_flag_handler and empty defaultFlags', () => {
  const input = createHealthyInput();
  input.hasDefaultFlagHandler = false;
  input.defaultFlagsCount = 0;

  const report = evaluateExperimentDiagnostics(input);
  const check = report.checks.find((c) => c.id === 'offline-fallback-handler');
  assert.ok(check);
  assert.equal(check.status, 'fail');
  assert.match(check.summary, /No default_flag_handler/i);
});

test('Bayesian verdict marks 95% credible interval crossing zero as Inconclusive — Keep Running', () => {
  const inconclusive = evaluateBayesianVerdict({
    isControl: false,
    credibleIntervalLower: -0.06,
    credibleIntervalUpper: 0.24,
  });
  assert.equal(inconclusive.crossesZero, true);
  assert.equal(inconclusive.verdict, 'Inconclusive — Keep Running');

  const winner = evaluateBayesianVerdict({
    isControl: false,
    credibleIntervalLower: 0.08,
    credibleIntervalUpper: 0.54,
  });
  assert.equal(winner.crossesZero, false);
  assert.equal(winner.verdict, 'Shippable Winner');

  const regression = evaluateBayesianVerdict({
    isControl: false,
    credibleIntervalLower: -0.35,
    credibleIntervalUpper: -0.04,
  });
  assert.equal(regression.crossesZero, false);
  assert.equal(regression.verdict, 'Regression — Do Not Ship');
});

test('normalizeExperimentResults parses Flagsmith snake_case Management API payload cleanly', () => {
  const normalized = normalizeExperimentResults(
    {
      id: 1,
      name: 'Checkout CTA Layout',
      feature_name: 'checkout_cta_layout',
      metric_name: 'checkout_completed',
      status: 'running',
      variants: [
        {
          variant_key: 'control',
          name: 'Standard Single-Column Checkout',
          is_control: true,
          exposures: 202,
          conversions: 24,
          conversion_rate: 0.1188,
        },
        {
          variant_key: 'variant_trust_bar',
          name: 'Compact Checkout with Instant Trust Summary',
          is_control: false,
          exposures: 198,
          conversions: 38,
          conversion_rate: 0.1919,
          relative_lift: 0.615,
          win_probability: 0.978,
          credible_interval_95: [0.092, 1.184],
        },
      ],
    },
    1,
    'live_proxy'
  );

  assert.equal(normalized.totalExposures, 400);
  assert.equal(normalized.overallVerdict, 'Shippable Winner');
  assert.equal(normalized.variants[1].crossesZero, false);
  assert.equal(normalized.variants[1].verdict, 'Shippable Winner');
});
