// The setup window of Velum: shows the terms of use, asks to accept them and runs
// Chromium's own installer, which is packed inside. Compiled by the C# compiler
// that is a part of Windows, see tools/installer.py. C# 5 only.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Program {
  [STAThread]
  static void Main() {
    bool first;
    using (new Mutex(true, "Local\\VelumSetup", out first)) {
      if (!first) return;
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      Application.Run(new SetupWindow());
    }
  }

  public static string Text(string name) {
    using (var reader = new StreamReader(Resource(name), Encoding.UTF8)) return reader.ReadToEnd();
  }
  public static Stream Resource(string name) {
    return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
  }
}

// Windows draws the text of a disabled button black, unreadable on this page.
sealed class RoundButton : Button {
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.Clear(Parent.BackColor);
    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
    int d = Height / 2, w = Width - 1, h = Height - 1;
    using (var path = new GraphicsPath())
    using (var brush = new SolidBrush(BackColor)) {
      path.AddArc(0, 0, d, d, 180, 90);
      path.AddArc(w - d, 0, d, d, 270, 90);
      path.AddArc(w - d, h - d, d, d, 0, 90);
      path.AddArc(0, h - d, d, d, 90, 90);
      path.CloseFigure();
      e.Graphics.FillPath(brush, path);
      if (Focused && ShowFocusCues) using (var pen = new Pen(Color.White, 2)) e.Graphics.DrawPath(pen, path);
    }
    TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, ForeColor,
                          TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
  }
}

// Fills up to Value percent; below zero a part of it runs along the line.
sealed class Line : Control {
  readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 30 };
  int value, step;
  public Line() {
    DoubleBuffered = true;
    timer.Tick += delegate { step = (step + 1) % 130; Invalidate(); };
  }
  public int Value {
    set { this.value = value; timer.Enabled = value < 0; Invalidate(); }
  }
  protected override void OnPaint(PaintEventArgs e) {
    using (var brush = new SolidBrush(ForeColor)) {
      if (value >= 0) e.Graphics.FillRectangle(brush, 0, 0, Width * value / 100, Height);
      else e.Graphics.FillRectangle(brush, Width * (step - 30) / 100, 0, Width * 30 / 100, Height);
    }
  }
}

sealed class SetupWindow : Form {
  // Read by the browser, see modules/core/speech/setup.js.
  const string Key = "Software\\Velum", Value = "AcceptedTerms";
  static readonly Color Night = Color.FromArgb(19, 29, 51), Panel = Color.FromArgb(28, 40, 66),
      Light = Color.FromArgb(233, 238, 247), Dim = Color.FromArgb(160, 174, 200), Blue = Color.FromArgb(1, 145, 253);

  readonly RichTextBox terms = new RichTextBox();
  readonly CheckBox accept = new CheckBox();
  readonly Button install = new RoundButton();
  readonly Label status = new Label();
  readonly Line progress = new Line();
  bool working;

  public SetupWindow() {
    SuspendLayout();
    AutoScaleDimensions = new SizeF(96, 96);
    AutoScaleMode = AutoScaleMode.Dpi;
    Font = new Font("Segoe UI", 10);
    Text = "Установка Velum";
    using (var icon = Program.Resource("velum.ico")) Icon = new Icon(icon);
    BackColor = Night;
    ForeColor = Light;
    ClientSize = new Size(620, 640);
    FormBorderStyle = FormBorderStyle.FixedSingle;
    MaximizeBox = false;
    StartPosition = FormStartPosition.CenterScreen;

    var logo = new PictureBox { Bounds = new Rectangle(28, 24, 56, 56), SizeMode = PictureBoxSizeMode.Zoom,
                                Image = Image.FromStream(Program.Resource("velum.png")) };
    var title = new Label { Bounds = new Rectangle(100, 20, 490, 38), Font = new Font("Segoe UI Semibold", 18), Text = "Velum" };
    var about = new Label { Bounds = new Rectangle(102, 58, 490, 24), ForeColor = Dim, Text = "Прочитайте условия использования, чтобы продолжить" };

    var frame = new Panel { Bounds = new Rectangle(28, 100, 564, 370), BackColor = Panel, Padding = new Padding(14, 12, 4, 12) };
    terms.Dock = DockStyle.Fill;
    terms.BorderStyle = BorderStyle.None;
    terms.BackColor = Panel;
    terms.ForeColor = Light;
    terms.ReadOnly = true;
    terms.DetectUrls = false;
    terms.Text = Program.Text("terms.txt").Replace("\r\n", "\n");
    terms.AccessibleName = "Условия использования";
    terms.HandleCreated += delegate { SetWindowTheme(terms.Handle, "DarkMode_Explorer", null); };
    frame.Controls.Add(terms);

    // Never ticked beforehand: this is the consent itself.
    accept.Bounds = new Rectangle(30, 484, 562, 28);
    accept.Text = "Я принимаю условия использования и лицензию голоса";
    accept.CheckedChanged += delegate { Refresh(accept.Checked); };
    status.Bounds = new Rectangle(28, 516, 564, 44);
    status.ForeColor = Dim;
    status.AutoEllipsis = true;
    status.Text = "После первого запуска Velum загрузит голос для чтения вслух, около 400 МБ. Права администратора не нужны.";
    progress.Bounds = new Rectangle(28, 566, 564, 4);
    progress.BackColor = Panel;
    progress.ForeColor = Blue;
    progress.Visible = false;

    install.Bounds = new Rectangle(312, 584, 280, 40);
    install.Text = "Согласиться и установить";
    install.Click += delegate { Start(); };
    Refresh(false);

    Controls.AddRange(new Control[] { logo, title, about, frame, accept, status, progress, install });
    FormClosing += delegate(object sender, FormClosingEventArgs e) {
      // A half-finished installation is worse than a minute of waiting.
      if (working && e.CloseReason == CloseReason.UserClosing) e.Cancel = true;
    };
    // Not on the box: a stray press of the space bar is no consent.
    Shown += delegate { terms.Focus(); terms.Select(0, 0); terms.ScrollToCaret(); };
    ResumeLayout(false);
  }

  [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)]
  static extern int SetWindowTheme(IntPtr window, string app, string ids);
  [DllImport("dwmapi.dll")]
  static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
  protected override void OnHandleCreated(EventArgs e) {
    base.OnHandleCreated(e);
    int on = 1;
    DwmSetWindowAttribute(Handle, 20, ref on, 4);  // A dark title bar.
  }

  void Refresh(bool ready) {
    install.Enabled = ready;
    install.BackColor = ready ? Blue : Panel;
    install.ForeColor = ready ? Color.White : Dim;
  }

  static string Folder {
    get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Velum\\Application"); }
  }

  static bool Running() {
    foreach (var process in Process.GetProcessesByName("chrome")) {
      using (process) {
        try {
          if (process.MainModule.FileName.StartsWith(Folder + "\\", StringComparison.OrdinalIgnoreCase)) return true;
        } catch (Exception) { }  // Somebody else's process.
      }
    }
    return false;
  }

  void Start() {
    if (!accept.Checked || working) return;
    if (!Environment.Is64BitOperatingSystem || Environment.OSVersion.Version.Major < 10) {
      Fail("Для Velum нужна 64-разрядная Windows 10 или 11.");
      return;
    }
    if (Running()) {
      Fail("Velum сейчас открыт. Закройте его и нажмите кнопку ещё раз.");
      return;
    }
    working = true;
    accept.AutoCheck = false;
    Refresh(false);
    status.ForeColor = Dim;
    status.Text = "Подготовка файлов…";
    progress.Value = 0;
    progress.Visible = true;
    new Thread(Install) { IsBackground = false }.Start();
  }

  void Fail(string text) {
    working = false;
    progress.Visible = false;
    status.ForeColor = Color.FromArgb(255, 170, 150);
    status.Text = text;
    accept.AutoCheck = true;
    Refresh(accept.Checked);
  }

  void Install() {
    // A new folder with a random name: nobody can have put anything there.
    string folder = Path.Combine(Path.GetTempPath(), "Velum-" + Guid.NewGuid().ToString("N"));
    string problem = null;
    try {
      Directory.CreateDirectory(folder);
      string file = Path.Combine(folder, "mini_installer.exe");
      using (var from = Program.Resource("mini_installer.exe"))
      using (var to = new FileStream(file, FileMode.CreateNew)) {
        var buffer = new byte[1 << 20];
        long done = 0;
        for (int read; (read = from.Read(buffer, 0, buffer.Length)) > 0;) {
          to.Write(buffer, 0, read);
          done += read;
          int percent = (int)(done * 100 / from.Length);
          Invoke((Action)delegate { progress.Value = percent; });
        }
      }
      Invoke((Action)delegate {
        status.Text = "Установка. Обычно это занимает около минуты…";
        progress.Value = -1;
      });
      var start = new ProcessStartInfo(file, "--do-not-launch-chrome") { UseShellExecute = false, WorkingDirectory = folder };
      using (var process = Process.Start(start)) {
        process.WaitForExit();
        if (process.ExitCode != 0) problem = "Не удалось установить Velum. Код ошибки: " + process.ExitCode + ".";
      }
      string browser = Path.Combine(Folder, "chrome.exe");
      if (problem == null && !File.Exists(browser)) problem = "Velum не найден после установки.";
      if (problem == null) {
        using (var key = Registry.CurrentUser.CreateSubKey(Key)) key.SetValue(Value, Program.Text("terms.version").Trim());
        try {
          Process.Start(new ProcessStartInfo(browser) { UseShellExecute = false, WorkingDirectory = Folder });
        } catch (Exception) {
          problem = "Velum установлен, но не открылся сам. Откройте его ярлыком на рабочем столе.";
        }
      }
    } catch (Exception error) {
      problem = "Не удалось установить Velum: " + error.Message;
    }
    try { Directory.Delete(folder, true); } catch (Exception) { }  // Windows cleans the folder up later.
    Invoke((Action)delegate {
      if (problem != null) { Fail(problem); return; }
      working = false;
      Close();
    });
  }
}
