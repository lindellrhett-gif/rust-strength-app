/**
 * Health Connect's privacy policy link. Its permission screen has a link to
 * the app's privacy policy, which opens whichever activity in the app
 * handles the rationale intent, and Google Play checks that it shows the
 * policy (the same one as in Play Console):
 *   - through Android 13: an activity with ACTION_SHOW_PERMISSIONS_RATIONALE;
 *   - from Android 14: an activity-alias for VIEW_PERMISSION_USAGE in the
 *     HEALTH_PERMISSIONS category, guarded by START_VIEW_PERMISSION_USAGE.
 * https://developer.android.com/health-and-fitness/health-connect/get-started
 *
 * react-native-health-connect's own config plugin points both at the main
 * activity, which would only open the app. So it isn't used (app.json lists
 * this one instead), and this adds a small activity of its own that opens
 * the privacy policy in the browser and closes. Android only; the rest of
 * Health Connect's setup (the permission screen's result, the <queries>
 * entry) comes with the library itself.
 */
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const PACKAGE = 'com.ruststrength.health';
const ACTIVITY = `${PACKAGE}.HealthPermissionsRationaleActivity`;
const ALIAS = 'ViewPermissionUsageActivity';

function kotlinSource(policyUrl) {
  return `package ${PACKAGE}

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle

/**
 * Opened from Health Connect's permission screen: shows the privacy policy
 * in the browser and closes. Written by plugins/withHealthConnectRationale.js.
 */
class HealthPermissionsRationaleActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(POLICY_URL)))
    } catch (e: ActivityNotFoundException) {
      // No browser on the phone: nothing to show it in.
    }
    finish()
  }

  companion object {
    private const val POLICY_URL = ${JSON.stringify(policyUrl)}
  }
}
`;
}

function withRationaleManifest(config) {
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.activity = (app.activity ?? []).filter((a) => a.$?.['android:name'] !== ACTIVITY);
    app.activity.push({
      $: {
        'android:name': ACTIVITY,
        'android:exported': 'true',
        'android:excludeFromRecents': 'true',
        'android:noHistory': 'true',
        'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
      },
      'intent-filter': [{ action: [{ $: { 'android:name': 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE' } }] }],
    });
    app['activity-alias'] = (app['activity-alias'] ?? []).filter((a) => a.$?.['android:name'] !== ALIAS);
    app['activity-alias'].push({
      $: {
        'android:name': ALIAS,
        'android:exported': 'true',
        'android:targetActivity': ACTIVITY,
        'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
          category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
        },
      ],
    });
    return c;
  });
}

function withRationaleActivitySource(config, policyUrl) {
  return withDangerousMod(config, [
    'android',
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'java', ...PACKAGE.split('.'));
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(path.join(dir, 'HealthPermissionsRationaleActivity.kt'), kotlinSource(policyUrl));
      return c;
    },
  ]);
}

module.exports = function withHealthConnectRationale(config, props = {}) {
  const policyUrl = props.policyUrl;
  if (typeof policyUrl !== 'string' || !/^https:\/\//.test(policyUrl)) {
    throw new Error('withHealthConnectRationale needs a policyUrl starting with https://');
  }
  return withRationaleActivitySource(withRationaleManifest(config), policyUrl);
};

module.exports.kotlinSource = kotlinSource;
module.exports.ACTIVITY = ACTIVITY;
