using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AuraHost
{
    // Windows / Microsoft Store shell for AURA Biomedical.
    // Serves the bundled Vite build (web\) from a virtual HTTPS origin so the
    // app launches offline, and opens outside links in the default browser.
    public sealed class MainForm : Form
    {
        private const string AppHost = "app.aura.redplanetapps.example";
        private const string AppOrigin = "https://" + AppHost;
        // Relative /api/* calls in the web build (library sync, alignment,
        // contact) are served by the live Vercel deployment (CORS: *).
        private const string ApiOrigin = "https://www.aurabiomedical.com";

        [DllImport("user32.dll")]
        private static extern uint GetDpiForWindow(IntPtr hwnd);

        private readonly WebView2 _web = new WebView2();
        private readonly Label _status = new Label();

        public MainForm()
        {
            Text = "AURA Biomedical";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.FromArgb(10, 8, 22);
            AutoScaleMode = AutoScaleMode.Dpi;
            StartPosition = FormStartPosition.Manual;

            _status.Dock = DockStyle.Fill;
            _status.ForeColor = Color.Gainsboro;
            _status.TextAlign = ContentAlignment.MiddleCenter;
            _status.Font = new Font("Segoe UI", 12f);
            _status.Text = "Starting AURA Biomedical…";

            _web.Dock = DockStyle.Fill;
            _web.DefaultBackgroundColor = BackColor;
            Controls.Add(_web);
            Controls.Add(_status);
            _status.BringToFront();

            Load += async (s, e) => { FitToScreen(); await InitAsync(); };
        }

        private async Task InitAsync()
        {
            try
            {
                var dataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "RedPlanetApps", "AURA", "WebView2");
                Directory.CreateDirectory(dataDir);
                var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
                await _web.EnsureCoreWebView2Async(env);

                var core = _web.CoreWebView2;
                var webRoot = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
                core.SetVirtualHostNameToFolderMapping(AppHost, webRoot, CoreWebView2HostResourceAccessKind.Allow);

                core.Settings.AreDevToolsEnabled = Environment.GetEnvironmentVariable("AURA_DEVTOOLS") == "1";
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = true;
                core.Settings.IsZoomControlEnabled = true;

                await core.AddScriptToExecuteOnDocumentCreatedAsync(
                    "(function(){if(location.origin!=='" + AppOrigin + "')return;" +
                    "var api='" + ApiOrigin + "';var f=window.fetch.bind(window);" +
                    "window.fetch=function(i,o){try{if(typeof i==='string'&&i.indexOf('/api/')===0){i=api+i;}" +
                    "else if(i&&i.url&&i.url.indexOf('" + AppOrigin + "/api/')===0){i=new Request(api+i.url.substring(" + AppOrigin.Length + "),i);}}catch(e){}" +
                    "return f(i,o);};window.__AURA_WINDOWS__=true;})();");

                core.WebMessageReceived += (s, a) =>
                {
                    if (!IsAppUri(a.Source)) return;
                    try
                    {
                        var json = a.WebMessageAsJson;
                        if (ReviewBridge.IsRequest(json))
                        {
                            _ = ReviewBridge.RequestAsync(this);
                            return;
                        }
                        if (ReviewBridge.IsStoreListingRequest(json))
                        {
                            bool opened = ReviewBridge.OpenStoreListing();
                            try { _web.CoreWebView2?.PostWebMessageAsJson(ReviewBridge.StoreListingResultJson(opened)); } catch { }
                        }
                    }
                    catch { }
                };

                core.NewWindowRequested += OnNewWindowRequested;
                core.NavigationStarting += OnNavigationStarting;
                core.NavigationCompleted += (s, a) => _status.Visible = false;
                core.ProcessFailed += OnProcessFailed;

                _web.SizeChanged += (s, a) => ApplyAdaptiveZoom();
                ApplyAdaptiveZoom();

                core.Navigate(AppOrigin + "/index.html");
            }
            catch (WebView2RuntimeNotFoundException)
            {
                _status.Text = "AURA needs the Microsoft Edge WebView2 Runtime.\n" +
                               "Install it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 and reopen AURA.";
            }
            catch (Exception ex)
            {
                _status.Text = "AURA could not start: " + ex.Message;
            }
        }

        // Sizes are physical pixels in a per-monitor DPI-aware process, so scale
        // the design sizes (device-independent pixels) by the monitor DPI.
        private void FitToScreen()
        {
            float scale = DpiScale();
            var wa = Screen.FromControl(this).WorkingArea;
            MinimumSize = new Size(Math.Min((int)(960 * scale), wa.Width), Math.Min((int)(600 * scale), wa.Height));
            Size = new Size(Math.Min((int)(1600 * scale), (int)(wa.Width * 0.9)),
                            Math.Min((int)(1000 * scale), (int)(wa.Height * 0.9)));
            Location = new Point(wa.Left + (wa.Width - Width) / 2, wa.Top + (wa.Height - Height) / 2);
        }

        // Monitor scale for this window (1.0 = 100%). Control.DeviceDpi stays at 96
        // in .NET Framework WinForms without extra config, so ask Windows directly.
        private float DpiScale()
        {
            uint dpi = 0;
            try { dpi = GetDpiForWindow(Handle); } catch (EntryPointNotFoundException) { }
            return (dpi == 0 ? 96 : dpi) / 96f;
        }

        // Grow text and controls on very large windows (4K monitors, classroom
        // displays) so the layout never becomes a small column. Windows display
        // scaling is already applied by WebView2; this only adds extra zoom when
        // the window is wider than 1920 device-independent pixels.
        private void ApplyAdaptiveZoom()
        {
            if (_web.CoreWebView2 == null) return;
            double widthDip = _web.Width / DpiScale();
            double zoom = widthDip > 1920 ? Math.Min(2.0, widthDip / 1920.0) : 1.0;
            if (Math.Abs(_web.ZoomFactor - zoom) > 0.01) _web.ZoomFactor = zoom;
        }

        private static bool IsAppUri(string uri) =>
            uri != null && (uri.StartsWith(AppOrigin + "/", StringComparison.OrdinalIgnoreCase) || string.Equals(uri, AppOrigin, StringComparison.OrdinalIgnoreCase));

        private void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            if (IsAppUri(e.Uri) || e.Uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase) ||
                e.Uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase) ||
                e.Uri.StartsWith("blob:", StringComparison.OrdinalIgnoreCase))
                return;
            e.Cancel = true;
            OpenExternal(e.Uri);
        }

        private void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (IsAppUri(e.Uri)) { _web.CoreWebView2.Navigate(e.Uri); return; }
            OpenExternal(e.Uri);
        }

        private static void OpenExternal(string uri)
        {
            if (Uri.TryCreate(uri, UriKind.Absolute, out var u) &&
                (u.Scheme == Uri.UriSchemeHttps || u.Scheme == Uri.UriSchemeHttp || u.Scheme == Uri.UriSchemeMailto))
            {
                try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); } catch { }
            }
        }

        private void OnProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
            {
                try { _web.Reload(); } catch { }
            }
        }
    }
}
