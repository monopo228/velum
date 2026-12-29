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

// The words of the window in the language of Windows. Others than these get English.
static class Words {
  static readonly string[,] All = {
    { "Установка Velum",
      "Velum Setup",
      "Velum-Installation",
      "Instalación de Velum" },
    { "Прочитайте условия использования, чтобы продолжить",
      "Read the terms of use to continue",
      "Lesen Sie die Nutzungsbedingungen, um fortzufahren",
      "Lee las condiciones de uso para continuar" },
    { "Условия использования",
      "Terms of use",
      "Nutzungsbedingungen",
      "Condiciones de uso" },
    { "Я принимаю условия использования и лицензию голоса",
      "I accept the terms of use and the license of the voice",
      "Ich akzeptiere die Nutzungsbedingungen und die Lizenz der Stimme",
      "Acepto las condiciones de uso y la licencia de la voz" },
    { "После первого запуска Velum загрузит голос для чтения вслух, около 400 МБ. Права администратора не нужны.",
      "After the first start Velum will download a voice for reading aloud, about 400 MB. No administrator rights are needed.",
      "Nach dem ersten Start lädt Velum eine Stimme zum Vorlesen, etwa 400 MB. Administratorrechte sind nicht nötig.",
      "Tras el primer inicio Velum descargará una voz para leer en voz alta, unos 400 MB. No se necesitan permisos de administrador." },
    { "Согласиться и установить",
      "Accept and install",
      "Akzeptieren und installieren",
      "Aceptar e instalar" },
    { "Для Velum нужна 64-разрядная Windows 10 или 11.",
      "Velum needs 64-bit Windows 10 or 11.",
      "Velum benötigt Windows 10 oder 11 (64 Bit).",
      "Velum necesita Windows 10 u 11 de 64 bits." },
    { "Velum сейчас открыт. Закройте его и нажмите кнопку ещё раз.",
      "Velum is open now. Close it and press the button again.",
      "Velum ist gerade geöffnet. Schließen Sie es und klicken Sie erneut auf die Schaltfläche.",
      "Velum está abierto. Ciérralo y pulsa el botón otra vez." },
    { "Подготовка файлов…",
      "Preparing the files…",
      "Dateien werden vorbereitet…",
      "Preparando los archivos…" },
    { "Установка. Обычно это занимает около минуты…",
      "Installing. It usually takes about a minute…",
      "Wird installiert. Das dauert meist etwa eine Minute…",
      "Instalando. Suele tardar alrededor de un minuto…" },
    { "Не удалось установить Velum. Код ошибки: ",
      "Velum could not be installed. Error code: ",
      "Velum konnte nicht installiert werden. Fehlercode: ",
      "No se pudo instalar Velum. Código de error: " },
    { "Velum не найден после установки.",
      "Velum was not found after the installation.",
      "Velum wurde nach der Installation nicht gefunden.",
      "No se encontró Velum tras la instalación." },
    { "Velum установлен, но не открылся сам. Откройте его ярлыком на рабочем столе.",
      "Velum is installed but did not open. Open it with the shortcut on the desktop.",
      "Velum ist installiert, wurde aber nicht geöffnet. Öffnen Sie es über die Verknüpfung auf dem Desktop.",
      "Velum está instalado, pero no se abrió. Ábrelo con el acceso directo del escritorio." },
    { "Не удалось установить Velum: ",
      "Velum could not be installed: ",
      "Velum konnte nicht installiert werden: ",
      "No se pudo instalar Velum: " },
  };
  static readonly int Language = Math.Max(0, Array.IndexOf(new[] { "ru", "en", "de", "es" }, Name()));
  public static bool Russian { get { return Language == 0; } }

  static string Name() {
    string name = System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
    return name == "ru" || name == "de" || name == "es" ? name : "en";
  }
  public static string In(string russian) {
    for (int i = 0; i < All.GetLength(0); ++i) if (All[i, 0] == russian) return All[i, Language];
    return russian;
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
    Text = Words.In("Установка Velum");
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
    var about = new Label { Bounds = new Rectangle(102, 58, 490, 24), ForeColor = Dim, Text = Words.In("Прочитайте условия использования, чтобы продолжить") };

    var frame = new Panel { Bounds = new Rectangle(28, 100, 564, 370), BackColor = Panel, Padding = new Padding(14, 12, 4, 12) };
    terms.Dock = DockStyle.Fill;
    terms.BorderStyle = BorderStyle.None;
    terms.BackColor = Panel;
    terms.ForeColor = Light;
    terms.ReadOnly = true;
    terms.DetectUrls = false;
    terms.Text = Program.Text(Words.Russian ? "terms.txt" : "terms.en.txt").Replace("\r\n", "\n");
    terms.AccessibleName = Words.In("Условия использования");
    terms.HandleCreated += delegate { SetWindowTheme(terms.Handle, "DarkMode_Explorer", null); };
    frame.Controls.Add(terms);

    // Never ticked beforehand: this is the consent itself.
    accept.Bounds = new Rectangle(30, 484, 562, 28);
    accept.Text = Words.In("Я принимаю условия использования и лицензию голоса");
    accept.CheckedChanged += delegate { Refresh(accept.Checked); };
    status.Bounds = new Rectangle(28, 516, 564, 44);
    status.ForeColor = Dim;
    status.AutoEllipsis = true;
    status.Text = Words.In("После первого запуска Velum загрузит голос для чтения вслух, около 400 МБ. Права администратора не нужны.");
    progress.Bounds = new Rectangle(28, 566, 564, 4);
    progress.BackColor = Panel;
    progress.ForeColor = Blue;
    progress.Visible = false;

    install.Bounds = new Rectangle(312, 584, 280, 40);
    install.Text = Words.In("Согласиться и установить");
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
      Fail(Words.In("Для Velum нужна 64-разрядная Windows 10 или 11."));
      return;
    }
    if (Running()) {
      Fail(Words.In("Velum сейчас открыт. Закройте его и нажмите кнопку ещё раз."));
      return;
    }
    working = true;
    accept.AutoCheck = false;
    Refresh(false);
    status.ForeColor = Dim;
    status.Text = Words.In("Подготовка файлов…");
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
        status.Text = Words.In("Установка. Обычно это занимает около минуты…");
        progress.Value = -1;
      });
      var start = new ProcessStartInfo(file, "--do-not-launch-chrome") { UseShellExecute = false, WorkingDirectory = folder };
      using (var process = Process.Start(start)) {
        process.WaitForExit();
        if (process.ExitCode != 0) problem = Words.In("Не удалось установить Velum. Код ошибки: ") + process.ExitCode + ".";
      }
      string browser = Path.Combine(Folder, "chrome.exe");
      if (problem == null && !File.Exists(browser)) problem = Words.In("Velum не найден после установки.");
      if (problem == null) {
        using (var key = Registry.CurrentUser.CreateSubKey(Key)) key.SetValue(Value, Program.Text("terms.version").Trim());
        try {
          Process.Start(new ProcessStartInfo(browser) { UseShellExecute = false, WorkingDirectory = Folder });
        } catch (Exception) {
          problem = Words.In("Velum установлен, но не открылся сам. Откройте его ярлыком на рабочем столе.");
        }
      }
    } catch (Exception error) {
      problem = Words.In("Не удалось установить Velum: ") + error.Message;
    }
    try { Directory.Delete(folder, true); } catch (Exception) { }  // Windows cleans the folder up later.
    Invoke((Action)delegate {
      if (problem != null) { Fail(problem); return; }
      working = false;
      Close();
    });
  }
}
