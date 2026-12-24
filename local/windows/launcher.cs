// AMZ ERP.exe: starts the ERP in the background if needed and opens its window.
//   --background  start only (used when Windows starts)
//   --stop        save and close everything (used by the installer)
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

static class Launcher
{
    static readonly string App = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Data = Environment.GetEnvironmentVariable("AMZ_ERP_DATA")
        ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AMZ ERP Data");

    static string Address()
    {
        string file = Path.Combine(Data, "config.json");
        Match port = File.Exists(file) ? Regex.Match(File.ReadAllText(file), "\"port\":\\s*(\\d+)") : Match.Empty;
        return "http://localhost:" + (port.Success ? port.Groups[1].Value : "3210");
    }

    // 0 when nothing answers, otherwise the HTTP status.
    static int Ask(string method, string path)
    {
        try
        {
            var request = (HttpWebRequest)WebRequest.Create(Address().Replace("localhost", "127.0.0.1") + path);
            request.Method = method;
            request.Timeout = 5000;
            request.Proxy = null;
            if (method == "POST") { request.Headers["x-erp-local"] = "1"; request.ContentLength = 0; }
            using (var answer = (HttpWebResponse)request.GetResponse()) return (int)answer.StatusCode;
        }
        catch (WebException error)
        {
            var answer = error.Response as HttpWebResponse;
            return answer == null ? 0 : (int)answer.StatusCode;
        }
    }

    static bool WaitFor(Func<bool> done, int seconds)
    {
        for (int i = 0; i < seconds * 4; i++) { if (done()) return true; Thread.Sleep(250); }
        return done();
    }

    static bool Start()
    {
        if (Ask("GET", "/local/notice") != 0) return true;
        var info = new ProcessStartInfo(Path.Combine(App, "runtime", "node.exe"), "server.js --log-file")
        {
            WorkingDirectory = App, UseShellExecute = false, CreateNoWindow = true
        };
        Process server = Process.Start(info);
        return WaitFor(() => server.HasExited || Ask("GET", "/local/notice") != 0, 30) && Ask("GET", "/local/notice") != 0;
    }

    static int Stop()
    {
        int answer = Ask("POST", "/local/api/stop");
        if (answer != 0 && answer != 200) return 1;
        string pid = Path.Combine(Data, "database", "postmaster.pid");
        return WaitFor(() => Ask("GET", "/local/notice") == 0 && (answer == 0 || !File.Exists(pid)), 60) ? 0 : 1;
    }

    static void Open()
    {
        foreach (string root in new[] { "ProgramFiles(x86)", "ProgramFiles" })
        {
            string edge = Path.Combine(Environment.GetEnvironmentVariable(root) ?? "", "Microsoft", "Edge", "Application", "msedge.exe");
            if (!File.Exists(edge)) continue;
            Process.Start(edge, "--app=" + Address() + "/");
            return;
        }
        Process.Start(Address() + "/");
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (Array.IndexOf(args, "--stop") >= 0) return Stop();
        bool background = Array.IndexOf(args, "--background") >= 0;
        bool started = Start();
        if (background) return started ? 0 : 1;
        if (started) { Open(); return 0; }
        MessageBox.Show("ERP shuru nahi ho saka. Is file mein wajah likhi hai:\n" + Path.Combine(Data, "erp.log"), "AMZ ERP",
            MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 1;
    }
}
