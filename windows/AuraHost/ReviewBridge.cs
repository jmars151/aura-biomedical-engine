using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Windows.Services.Store;

namespace AuraHost
{
    // Microsoft Store rating UI (StoreContext.RequestRateAndReviewAppAsync) and
    // external Store review page launcher for AURA Biomedical.
    // No extra AppxManifest capabilities required. Unpackaged or older Windows
    // builds no-op gracefully when the Store UI is unavailable.
    internal static class ReviewBridge
    {
        private const string StoreReviewUri = "ms-windows-store://review/?ProductId=9N1J25MPLV6R";
        private const string StoreWebUrl = "https://apps.microsoft.com/detail/9N1J25MPLV6R";

        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("3E68D4BD-7135-4D10-8018-9FB6D9F33FA1")]
        private interface IInitializeWithWindow
        {
            void Initialize(IntPtr hwnd);
        }

        public static bool IsRequest(string json)
        {
            if (string.IsNullOrEmpty(json)) return false;
            return json.IndexOf("\"rpa-review\"", StringComparison.Ordinal) >= 0;
        }

        public static bool IsStoreListingRequest(string json)
        {
            if (string.IsNullOrEmpty(json)) return false;
            return json.IndexOf("\"rpa-store-listing\"", StringComparison.Ordinal) >= 0;
        }

        public static string StoreListingResultJson(bool opened) =>
            opened
                ? "{\"t\":\"rpa-store-listing-result\",\"opened\":true}"
                : "{\"t\":\"rpa-store-listing-result\",\"opened\":false}";

        public static bool OpenStoreListing()
        {
            try
            {
                Process.Start(new ProcessStartInfo(StoreReviewUri) { UseShellExecute = true });
                return true;
            }
            catch
            {
                try
                {
                    Process.Start(new ProcessStartInfo(StoreWebUrl) { UseShellExecute = true });
                    return true;
                }
                catch
                {
                    return false;
                }
            }
        }

        public static async Task RequestAsync(Form form)
        {
            if (form == null || form.IsDisposed) return;
            if (form.InvokeRequired)
            {
                form.BeginInvoke(new Action(() => { _ = RequestAsync(form); }));
                return;
            }
            if (!form.Visible || form.WindowState == FormWindowState.Minimized) return;
            try
            {
                StoreContext context = StoreContext.GetDefault();
                ((IInitializeWithWindow)(object)context).Initialize(form.Handle);
                await context.RequestRateAndReviewAppAsync();
            }
            catch
            {
                // Sideloaded unpackaged host, or Store UI unavailable.
            }
        }
    }
}
