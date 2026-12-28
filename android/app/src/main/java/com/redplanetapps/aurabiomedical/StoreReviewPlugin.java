package com.redplanetapps.aurabiomedical;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleOwner;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.play.core.review.ReviewInfo;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;
import java.util.concurrent.atomic.AtomicBoolean;

// Native Google Play In-App Review and Play Store listing bridge for AURA Biomedical.
@CapacitorPlugin(name = "StoreReview")
public class StoreReviewPlugin extends Plugin {
    private static final String PLAY_PACKAGE_ID = "com.redplanetapps.aurabiomedical";
    private static final String PLAY_STORE_PACKAGE = "com.android.vending";
    private static final String MARKET_URI = "market://details?id=" + PLAY_PACKAGE_ID;
    private static final String PLAY_WEB_URL =
            "https://play.google.com/store/apps/details?id=" + PLAY_PACKAGE_ID;

    @PluginMethod
    public void requestReview(PluginCall call) {
        AtomicBoolean resolved = new AtomicBoolean(false);
        Activity activity = getActivity();
        if (!isActivityForeground(activity)) {
            resolveOnce(call, resolved, "requested", false);
            return;
        }

        try {
            activity.runOnUiThread(() -> {
                if (!isActivityForeground(activity)) {
                    resolveOnce(call, resolved, "requested", false);
                    return;
                }

                try {
                    ReviewManager manager = ReviewManagerFactory.create(activity);
                    Task<ReviewInfo> request = manager.requestReviewFlow();
                    request.addOnCompleteListener(task -> {
                        try {
                            Activity currentActivity = getActivity();
                            if (
                                task != null
                                && task.isSuccessful()
                                && task.getResult() != null
                                && isActivityForeground(currentActivity)
                            ) {
                                ReviewInfo reviewInfo = task.getResult();
                                Task<Void> flow = manager.launchReviewFlow(currentActivity, reviewInfo);
                                if (flow == null) {
                                    resolveOnce(call, resolved, "requested", false);
                                    return;
                                }
                                flow.addOnCompleteListener(flowTask ->
                                    resolveOnce(
                                        call,
                                        resolved,
                                        "requested",
                                        flowTask != null && flowTask.isSuccessful()
                                    )
                                );
                            } else {
                                resolveOnce(call, resolved, "requested", false);
                            }
                        } catch (Exception ex) {
                            resolveOnce(call, resolved, "requested", false);
                        }
                    });
                } catch (Exception ex) {
                    resolveOnce(call, resolved, "requested", false);
                }
            });
        } catch (Exception ex) {
            resolveOnce(call, resolved, "requested", false);
        }
    }

    @PluginMethod
    public void openStoreListing(PluginCall call) {
        AtomicBoolean resolved = new AtomicBoolean(false);
        Activity activity = getActivity();
        if (!isActivityForeground(activity)) {
            resolveOnce(call, resolved, "opened", false);
            return;
        }

        try {
            activity.runOnUiThread(() -> {
                Activity currentActivity = getActivity();
                if (!isActivityForeground(currentActivity)) {
                    resolveOnce(call, resolved, "opened", false);
                    return;
                }

                boolean opened = false;
                try {
                    opened = tryStartIntent(currentActivity, playStoreAppIntent())
                            || tryStartIntent(currentActivity, marketIntent())
                            || tryStartIntent(currentActivity, webStoreIntent());
                } catch (Exception ex) {
                    opened = false;
                }
                resolveOnce(call, resolved, "opened", opened);
            });
        } catch (Exception ex) {
            resolveOnce(call, resolved, "opened", false);
        }
    }

    private static boolean isActivityForeground(Activity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            return false;
        }
        if (activity instanceof LifecycleOwner) {
            try {
                Lifecycle.State state = ((LifecycleOwner) activity).getLifecycle().getCurrentState();
                return state.isAtLeast(Lifecycle.State.RESUMED);
            } catch (Exception ex) {
                return false;
            }
        }
        return true;
    }

    private static Intent playStoreAppIntent() {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(MARKET_URI));
        intent.setPackage(PLAY_STORE_PACKAGE);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return intent;
    }

    private static Intent marketIntent() {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(MARKET_URI));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return intent;
    }

    private static Intent webStoreIntent() {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(PLAY_WEB_URL));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return intent;
    }

    private static boolean tryStartIntent(Activity activity, Intent intent) {
        try {
            activity.startActivity(intent);
            return true;
        } catch (ActivityNotFoundException ex) {
            return false;
        } catch (Exception ex) {
            return false;
        }
    }

    private static void resolveOnce(PluginCall call, AtomicBoolean resolved, String key, boolean value) {
        if (resolved.compareAndSet(false, true)) {
            JSObject result = new JSObject();
            result.put(key, value);
            call.resolve(result);
        }
    }
}
