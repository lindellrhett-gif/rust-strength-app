import { APP_STORE_URL, PLAY_STORE_URL, inviteMessage, storeUrlFor } from '@/domain/invite';

describe('inviteMessage', () => {
  test('names your username once you have chosen one, then the App Store link', () => {
    expect(inviteMessage({ username: 'heavy_lifter', usernameChosen: true })).toBe(
      `I'm training with Rust Strength. Add me as a friend: @heavy_lifter\n${APP_STORE_URL}`,
    );
  });

  test('leaves out a username you have not chosen', () => {
    const message = inviteMessage({ username: 'user_8f3a2c', usernameChosen: false });
    expect(message).not.toContain('user_8f3a2c');
    expect(message).toBe(`I'm training with Rust Strength. Join me and add me as a friend.\n${APP_STORE_URL}`);
  });

  test('works before the profile has loaded', () => {
    expect(inviteMessage()).toContain(APP_STORE_URL);
    expect(inviteMessage({ username: '', usernameChosen: true })).not.toContain('@');
  });

  test('links to the Rust Strength listing', () => {
    expect(APP_STORE_URL).toBe('https://apps.apple.com/app/rust-strength/id6811736131');
  });

  test('links to Google Play when sent from Android', () => {
    expect(inviteMessage({ username: 'heavy_lifter', usernameChosen: true }, 'android')).toBe(
      `I'm training with Rust Strength. Add me as a friend: @heavy_lifter\n${PLAY_STORE_URL}`,
    );
    expect(inviteMessage({}, 'android')).not.toContain(APP_STORE_URL);
    expect(PLAY_STORE_URL).toBe('https://play.google.com/store/apps/details?id=com.ruststrength.app');
  });

  test('with referrals on, tells the friend to name you', () => {
    expect(inviteMessage({ username: 'heavy_lifter', usernameChosen: true }, 'ios', { referrals: true })).toBe(
      `I'm training with Rust Strength. Add me as a friend: @heavy_lifter\nWhen the app asks who invited you, enter @heavy_lifter.\n${APP_STORE_URL}`,
    );
    expect(inviteMessage({ username: 'user_8f3a2c', usernameChosen: false }, 'ios', { referrals: true })).not.toContain('invited');
  });

  test('picks the store by platform', () => {
    expect(storeUrlFor('ios')).toBe(APP_STORE_URL);
    expect(storeUrlFor('android')).toBe(PLAY_STORE_URL);
    expect(inviteMessage({}, 'ios')).toContain(APP_STORE_URL);
  });
});
