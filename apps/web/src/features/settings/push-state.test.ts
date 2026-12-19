import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isBrave, isIos, isServerNotConfigured, isStandalone, pushUiState, type PushFacts } from './push-state.ts';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD_OLD =
  'Mozilla/5.0 (iPad; CPU OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1';
const DESKTOP =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const facts = (overrides: Partial<PushFacts> = {}): PushFacts => ({
  userAgent: DESKTOP,
  standalone: false,
  supported: true,
  permission: 'default',
  subscribed: false,
  serverConfigured: true,
  ...overrides,
});

describe('isIos', () => {
  it('recognises iPhone, iPad and iPod and nothing else', () => {
    assert.equal(isIos(IPHONE), true);
    assert.equal(isIos(IPAD_OLD), true);
    assert.equal(isIos('Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)'), true);
    assert.equal(isIos(DESKTOP), false);
  });
});

describe('isStandalone', () => {
  it('takes either navigator.standalone or the display-mode media query', () => {
    assert.equal(isStandalone({ standalone: true }, false), true);
    assert.equal(isStandalone({ standalone: false }, true), true);
    assert.equal(isStandalone({}, false), false);
  });
});

describe('isBrave', () => {
  it('reads the navigator.brave marker', () => {
    assert.equal(isBrave({ brave: { isBrave: () => true } }), true);
    assert.equal(isBrave({}), false);
    assert.equal(isBrave(undefined), false);
  });
});

describe('pushUiState', () => {
  it('sends an iOS 16.4+ Safari tab to the Home Screen instructions', () => {
    assert.equal(pushUiState(facts({ userAgent: IPHONE, supported: false })), 'install');
  });

  it('says the browser cannot when the iOS web app is installed and push is still missing', () => {
    assert.equal(pushUiState(facts({ userAgent: IPHONE, supported: false, standalone: true })), 'unsupported');
  });

  it('says the browser cannot on an iOS older than 16.4, installed or not', () => {
    assert.equal(pushUiState(facts({ userAgent: IPAD_OLD, supported: false })), 'unsupported');
    assert.equal(pushUiState(facts({ userAgent: IPAD_OLD, supported: false, standalone: true })), 'unsupported');
  });

  it('says the browser cannot on a desktop browser without PushManager', () => {
    assert.equal(pushUiState(facts({ supported: false })), 'unsupported');
  });

  it('blames the server when its VAPID keys are missing, not the browser', () => {
    assert.equal(pushUiState(facts({ serverConfigured: false })), 'server');
  });

  it('keeps a denied permission ahead of the server check, because the user can unblock it', () => {
    assert.equal(pushUiState(facts({ permission: 'denied', serverConfigured: false })), 'denied');
  });

  it('is on when subscribed or off when not, with the server configured', () => {
    assert.equal(pushUiState(facts({ subscribed: true })), 'on');
    assert.equal(pushUiState(facts()), 'off');
  });
});

describe('isServerNotConfigured', () => {
  it('matches only the API code of a Worker without VAPID keys', () => {
    assert.equal(isServerNotConfigured('push_not_configured'), true);
    assert.equal(isServerNotConfigured('internal'), false);
    assert.equal(isServerNotConfigured(undefined), false);
  });
});
