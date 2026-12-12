using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class OfficeSetup
{
    private const string Name = "AMZ ERP (Office)";
    private const string Share = @"\\DESKTOP-BOBNOK6\OfficeData\AMZ ERP";
    private const string ConnectionFile = "AMZ-ERP-connection.json";
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    private static readonly string AppFolder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AMZ ERP");
    private static readonly string AppPath = Path.Combine(AppFolder, "AMZ ERP.exe");
    private static readonly string LocalConfig = Path.Combine(AppFolder, ConnectionFile);
    private static readonly string[] WebViewFiles = {
        "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll"
    };

    public sealed class Connection
    {
        public string server { get; set; }
        public string fallback { get; set; }
    }

    public sealed class Health
    {
        public bool ok { get; set; }
        public string service { get; set; }
        public string backend { get; set; }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length == 2 && (args[0] == "--check" || args[0] == "--install"))
        {
            try
            {
                if (args[0] == "--install") { Install(args[1]); return 0; }
                return FindServer(ReadFolder(args[1])) == null ? 2 : 0;
            }
            catch { return 1; }
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            if (Application.ExecutablePath.Equals(AppPath, StringComparison.OrdinalIgnoreCase)
                && Array.IndexOf(args, "--configure") < 0 && File.Exists(LocalConfig))
            {
                var server = FindServer(Json.Deserialize<Connection>(File.ReadAllText(LocalConfig)));
                if (server != null) return OpenApp(server, Array.IndexOf(args, "--check-window") >= 0);
                if (Array.IndexOf(args, "--check-window") < 0)
                    MessageBox.Show("The office server is unavailable. Connect to the office network and reopen AMZ ERP. Use Change office folder from Start if the server moved.", Name);
                return 2;
            }
            using (var form = new SetupForm()) Application.Run(form);
            return 0;
        }
        catch (Exception exception)
        {
            MessageBox.Show(exception.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static Connection ReadFolder(string folder)
    {
        var file = Path.Combine(folder, ConnectionFile);
        if (!File.Exists(file)) file = Path.Combine(folder, "AMZ ERP", ConnectionFile);
        if (!File.Exists(file)) throw new InvalidOperationException(
            "Select the OfficeData share or its AMZ ERP folder. If Windows asks for share access, open OfficeData in File Explorer first.");
        return Json.Deserialize<Connection>(File.ReadAllText(file));
    }

    private static Uri FindServer(Connection config)
    {
        if (config == null) return null;
        foreach (var address in new[] { config.server, config.fallback })
        {
            Uri uri;
            if (!Uri.TryCreate(address, UriKind.Absolute, out uri) || uri.Scheme != "http" ||
                uri.Port != 3080 || uri.PathAndQuery != "/" || uri.Fragment != "" || uri.UserInfo != "" ||
                (uri.Host != "192.168.100.11" && !uri.Host.Equals("DESKTOP-BOBNOK6", StringComparison.OrdinalIgnoreCase))) continue;
            try
            {
                var request = WebRequest.CreateHttp(new Uri(uri, "/api/health"));
                request.Proxy = null;
                request.AllowAutoRedirect = false;
                request.Timeout = 3500;
                request.ReadWriteTimeout = 3500;
                using (var response = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    var server = Json.Deserialize<Health>(reader.ReadToEnd());
                    if (response.StatusCode == HttpStatusCode.OK && server.ok &&
                        server.service == "amz-erp-api" && server.backend == "local-postgresql") return uri;
                }
            }
            catch (WebException) { }
        }
        return null;
    }

    private static int OpenApp(Uri server, bool check = false)
    {
        using (var form = new ErpWindow())
        {
            int result = check ? 3 : 0;
            if (check) { form.ShowInTaskbar = false; form.Opacity = 0; }
            form.Shown += async delegate {
                try
                {
                    var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(AppFolder, "AppProfile"));
                    await form.Initialize(environment);
                    if (check)
                        form.View.CoreWebView2.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs args) {
                            result = args.IsSuccess ? 0 : 4;
                            form.Close();
                        };
                    form.View.Source = server;
                }
                catch (Exception error)
                {
                    result = 3;
                    if (!check) MessageBox.Show(form, error.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    form.Close();
                }
            };
            form.ShowDialog();
            return result;
        }
    }

    private sealed class ErpWindow : Form
    {
        public readonly WebView2 View = new WebView2 { Dock = DockStyle.Fill };

        public ErpWindow()
        {
            Text = OfficeSetup.Name;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1200, 800);
            Controls.Add(View);
        }

        public async Task Initialize(CoreWebView2Environment environment)
        {
            await View.EnsureCoreWebView2Async(environment);
            View.CoreWebView2.DocumentTitleChanged += delegate {
                Text = String.IsNullOrWhiteSpace(View.CoreWebView2.DocumentTitle)
                    ? OfficeSetup.Name : OfficeSetup.Name + " - " + View.CoreWebView2.DocumentTitle;
            };
            View.CoreWebView2.NewWindowRequested += async delegate(object sender, CoreWebView2NewWindowRequestedEventArgs args) {
                var deferral = args.GetDeferral();
                ErpWindow popup = null;
                try
                {
                    popup = new ErpWindow();
                    popup.Show(this);
                    await popup.Initialize(environment);
                    args.NewWindow = popup.View.CoreWebView2;
                }
                catch (Exception error)
                {
                    args.Handled = true;
                    if (popup != null) popup.Close();
                    MessageBox.Show(this, error.Message, OfficeSetup.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                finally { deferral.Complete(); }
            };
            View.CoreWebView2.WindowCloseRequested += delegate { if (Owner != null) Close(); };
        }
    }

    private static void Shortcut(string folder, string label, string arguments)
    {
        Directory.CreateDirectory(folder);
        var shellType = Type.GetTypeFromProgID("WScript.Shell");
        var shell = Activator.CreateInstance(shellType);
        object link = null;
        try
        {
            link = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell,
                new object[] { Path.Combine(folder, label + ".lnk") });
            var type = link.GetType();
            type.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { AppPath });
            type.InvokeMember("Arguments", BindingFlags.SetProperty, null, link, new object[] { arguments });
            type.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { AppPath + ",0" });
            type.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
        }
        finally
        {
            if (link != null) Marshal.FinalReleaseComObject(link);
            Marshal.FinalReleaseComObject(shell);
        }
    }

    private static Uri Install(string folder)
    {
        var config = ReadFolder(folder);
        var server = FindServer(config);
        if (server == null) throw new InvalidOperationException(
            "Could not connect to the main ERP server. Check the office network and make sure the main PC is running.");
        InstallApp(config);
        return server;
    }

    private static void InstallApp(Connection config)
    {
        CoreWebView2Environment.GetAvailableBrowserVersionString();
        Directory.CreateDirectory(AppFolder);
        if (!Application.ExecutablePath.Equals(AppPath, StringComparison.OrdinalIgnoreCase))
        {
            var source = Path.GetDirectoryName(Application.ExecutablePath);
            foreach (var file in WebViewFiles)
                if (!File.Exists(Path.Combine(source, file))) throw new InvalidOperationException("Extract all files from the AMZ ERP installer ZIP before running setup.");
            foreach (var file in WebViewFiles) File.Copy(Path.Combine(source, file), Path.Combine(AppFolder, file), true);
            File.Copy(Application.ExecutablePath, AppPath, true);
        }
        File.WriteAllText(LocalConfig, Json.Serialize(config));
        var startMenu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "AMZ ERP");
        Shortcut(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name, "");
        Shortcut(startMenu, Name, "");
        Shortcut(startMenu, "Change office folder", "--configure");
    }

    private sealed class SetupForm : Form
    {
        private readonly TextBox folder = new TextBox();
        private readonly Label status = new Label();
        private readonly Button install = new Button();

        public SetupForm()
        {
            Text = "AMZ ERP Office Setup";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(570, 225);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            Font = new Font("Segoe UI", 10);
            Controls.Add(new Label { Text = "Install AMZ ERP", Font = new Font("Segoe UI", 20, FontStyle.Bold), Location = new Point(22, 16), AutoSize = true });
            Controls.Add(new Label { Text = "Select the shared OfficeData folder on the main PC.", Location = new Point(24, 66), AutoSize = true });
            folder.SetBounds(24, 97, 420, 26);
            folder.Text = Share;
            Controls.Add(folder);
            var browse = new Button { Text = "Browse…", Location = new Point(452, 96), Size = new Size(92, 29) };
            browse.Click += delegate {
                using (var picker = new FolderBrowserDialog { Description = "Select OfficeData or its AMZ ERP subfolder", ShowNewFolderButton = false })
                    if (picker.ShowDialog(this) == DialogResult.OK) folder.Text = picker.SelectedPath;
            };
            Controls.Add(browse);
            status.SetBounds(24, 134, 520, 35);
            status.Text = "After setup, sign in with your assigned local ERP account.";
            Controls.Add(status);
            var cancel = new Button { Text = "Cancel", Location = new Point(324, 177), Size = new Size(100, 32), DialogResult = DialogResult.Cancel };
            Controls.Add(cancel);
            CancelButton = cancel;
            install.Text = "Install & Open";
            install.SetBounds(434, 177, 110, 32);
            install.Click += InstallClicked;
            Controls.Add(install);
            AcceptButton = install;
        }

        private async void InstallClicked(object sender, EventArgs args)
        {
            install.Enabled = false;
            status.Text = "Checking the shared folder and main ERP server…";
            string selected = folder.Text.Trim();
            try
            {
                Connection config = ReadFolder(selected);
                Uri server = await Task.Run(() => FindServer(config));
                if (server == null) throw new InvalidOperationException("The office ERP server is not reachable.");
                InstallApp(config);
                Close();
                Process.Start(new ProcessStartInfo(AppPath) { UseShellExecute = true });
            }
            catch (Exception exception)
            {
                status.Text = "Installation could not finish.";
                MessageBox.Show(this, exception.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            finally { if (!IsDisposed) install.Enabled = true; }
        }
    }
}
