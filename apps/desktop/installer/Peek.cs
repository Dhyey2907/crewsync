// The Windows installer's face: two heads come up from behind the taskbar and ask before anything is installed.
// It only draws and asks. build/installer.nsh starts it, waits for the answer and does the installing itself.
// They talk through files in the installer's own temporary folder:
//   go.txt    written here: the folder to install into
//   no.txt    written here: do not install
//   done.txt  written by the installer: what to open
// Usage: CrewSyncSetup.exe <talk folder> <install folder> <app size in KB> <installer process id>
// Kept to C# 5, so the compiler that comes with Windows can build it (see build.mjs).
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

[assembly: System.Reflection.AssemblyTitle("CrewSync Setup")]
[assembly: System.Reflection.AssemblyProduct("CrewSync")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

namespace CrewSync.Setup {
  static class Look {
    public static readonly Color Ink = Color.FromRgb(0x1C, 0x1F, 0x26), Blue = Color.FromRgb(0x4C, 0x8D, 0xFF), Asleep = Color.FromRgb(0x43, 0x49, 0x57),
      AsleepEye = Color.FromRgb(0x8B, 0x92, 0xA1), Quiet = Color.FromRgb(0x53, 0x59, 0x65), OnBlue = Color.FromRgb(0x0D, 0x14, 0x24);
    public static SolidColorBrush Brush(Color c) { var b = new SolidColorBrush(c); b.Freeze(); return b; }
    public static double Clamp(double x) { return Math.Max(0, Math.Min(1, x)); }
    public static double Part(double x, double from, double to) { return Clamp((x - from) / (to - from)); }
    public static double Mix(double a, double b, double t) { return a + (b - a) * t; }
    public static double Out(double x) { return 1 - Math.Pow(1 - x, 3); }
    /** Goes a little past the end and comes back. */
    public static double Back(double x) { return x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.2 * Math.Pow(x - 1, 3) + 1.2 * Math.Pow(x - 1, 2); }
    public static double Hop(double t) { return t > 0 && t < 1.2 ? -Math.Abs(Math.Sin(t / 1.2 * Math.PI * 2)) * 18 * (1 - t / 1.2) : 0; }
    public static Color Blend(Color a, Color b, double t) {
      return Color.FromRgb((byte)Mix(a.R, b.R, t), (byte)Mix(a.G, b.G, t), (byte)Mix(a.B, b.B, t));
    }
  }

  /** The two heads and the line between them. Everything is drawn from a few numbers, so any moment can be drawn. */
  class Heads : FrameworkElement {
    public const double Wide = 720, High = 300;
    const double Ana = 48, Ben = 522, Up = 134, Peeking = 190, Hidden = 316, Size = 1.5;
    public double AnaUp, BenUp, Reach, Awake, Tight, SinceReady = -1, Clock;

    string drawn;
    /** Draw again, but only if something would look different: most of the time nothing moves. */
    public void Refresh() {
      var now = string.Join(" ", Math.Round(AnaUp, 3), Math.Round(BenUp, 3), Math.Round(Reach, 3), Math.Round(Awake, 2), Math.Round(Tight, 2),
        SinceReady > 0 && SinceReady < 1.4 ? SinceReady : 9, Clock % 3.1 < .13, (Clock + 1) % 3.1 < .13);
      if (now != drawn) { drawn = now; InvalidateVisual(); }
    }

    static Pen Line(Color c, double w) {
      var p = new Pen(Look.Brush(c), w) {StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round, LineJoin = PenLineJoin.Round};
      p.Freeze();
      return p;
    }

    static readonly Geometry Prompt = Geometry.Parse("M39,52L60,70 39,88"), Smile = Geometry.Parse("M38,70Q50,78 62,70");
    static readonly Brush Edge = new SolidColorBrush(Color.FromArgb(46, 0x1C, 0x1F, 0x26));

    void Head(DrawingContext d, double x, double y, Color colour, Color eye, bool open, bool prompt) {
      d.PushTransform(new MatrixTransform(Size, 0, 0, Size, x, y));
      // A faint edge, so the white head still shows in front of a white window.
      var edge = new Pen(Edge, 11.4) {StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round};
      d.DrawLine(edge, new Point(50, 32), new Point(50, 12));
      d.DrawEllipse(Edge, null, new Point(50, 11), 10.2, 10.2);
      d.DrawRoundedRectangle(Edge, null, new Rect(.8, 26.8, 98.4, 92.4), 25, 25);
      var fill = Look.Brush(colour);
      d.DrawLine(Line(colour, 9), new Point(50, 32), new Point(50, 12));
      d.DrawEllipse(fill, null, new Point(50, 11), 9, 9);
      d.DrawRoundedRectangle(fill, null, new Rect(2, 28, 96, 90), 24, 24);
      if (!open) d.DrawGeometry(null, Line(eye, 6), Smile);
      else if (prompt) d.DrawGeometry(null, Line(eye, 12), Prompt);
      else d.DrawLine(Line(eye, 12), new Point(37, 71), new Point(63, 71));
      d.Pop();
    }

    protected override void OnRender(DrawingContext d) {
      d.PushClip(new RectangleGeometry(new Rect(0, 0, Wide, High)));
      var blinkA = Clock % 3.1 < .13; var blinkB = (Clock + 1) % 3.1 < .13;
      var top = Look.Mix(Hidden, Up, AnaUp) + Look.Hop(SinceReady);
      var benTop = Look.Mix(Hidden, Look.Mix(Peeking, Up, Look.Out(Reach)), BenUp) + Look.Hop(SinceReady - .12);
      if (Reach > 0 && AnaUp > .5) {
        double from = 198, to = 522, y = 212 + Look.Mix(60, 0, AnaUp), sag = Look.Mix(60, 8, Tight);
        var g = new StreamGeometry(); var end = new Point(from, y);
        using (var c = g.Open()) {
          c.BeginFigure(end, false, false);
          for (var i = 1; i <= 40; i++) { var u = i / 40.0 * Reach; end = new Point(Look.Mix(from, to, u), y + 2 * sag * u * (1 - u)); c.LineTo(end, true, true); }
        }
        g.Freeze();
        d.DrawGeometry(null, Line(Colors.White, 6), g);
        d.DrawGeometry(null, Line(Look.Ink, 3), g);
        if (Awake < 1) { d.DrawEllipse(Brushes.White, null, end, 9, 9); d.DrawEllipse(Look.Brush(Look.Blue), null, end, 7, 7); }
      }
      Head(d, Ana, top, Colors.White, Look.Ink, !blinkA, true);
      Head(d, Ben, benTop, Look.Blend(Look.Asleep, Look.Blue, Awake), Look.Blend(Look.AsleepEye, Colors.White, Awake), Awake > .5 && !blinkB, false);
      d.Pop();
    }
  }

  enum Stage { Asking, Installing, Ready, Failed, Leaving }

  class PeekWindow : Window {
    readonly string talk, original; readonly long size; readonly Process installer;
    string folder, open;
    readonly Heads heads = new Heads {Width = Heads.Wide, Height = Heads.High};
    readonly Grid cards = new Grid {Width = Heads.Wide, Height = Heads.High};
    readonly DispatcherTimer timer = new DispatcherTimer(DispatcherPriority.Render) {Interval = TimeSpan.FromMilliseconds(15)};
    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly bool still = !SystemParameters.ClientAreaAnimation;
    Stage stage = Stage.Asking; double stageAt, last; double shown; double measured; volatile string step = "Getting ready";
    TextBlock stepText, percentText, folderText, note; Border card; bool cardShown; Button install;

    public PeekWindow(string talk, string folder, long size, int pid) {
      this.talk = talk; this.folder = original = folder; this.size = size;
      try { installer = Process.GetProcessById(pid); } catch (ArgumentException) { }
      Title = "CrewSync Setup"; Width = Heads.Wide; Height = Heads.High;
      WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize; AllowsTransparency = true; Background = Brushes.Transparent;
      Topmost = true; ShowInTaskbar = true; WindowStartupLocation = WindowStartupLocation.Manual; UseLayoutRounding = true;
      FontFamily = new FontFamily("Figtree, Segoe UI Variable Text, Segoe UI"); FontSize = 14; Foreground = Look.Brush(Look.Ink);
      TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
      var icon = System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream("icon");
      if (icon != null) Icon = BitmapFrame.Create(icon);
      var root = new Grid(); root.Children.Add(heads); root.Children.Add(cards); Content = root;
      // The bottom edge of the free part of the screen is the top of the taskbar, so the heads come out from behind it.
      var area = SystemParameters.WorkArea; Left = area.Left + (area.Width - Width) / 2; Top = area.Bottom - Height;
      Closing += (s, e) => { if (stage == Stage.Installing) e.Cancel = true; else if (stage == Stage.Asking) Say("no.txt", ""); };
      KeyDown += (s, e) => { if (e.Key == Key.Escape) { if (stage == Stage.Asking) Refuse(); else if (stage == Stage.Ready || stage == Stage.Failed) Leave(); } };
      Loaded += (s, e) => { Activate(); timer.Tick += Frame; timer.Start(); };
    }

    double Now { get { return clock.Elapsed.TotalSeconds; } }
    void To(Stage next) { stage = next; stageAt = Now; cardShown = false; if (card != null) { cards.Children.Remove(card); card = null; } }

    /** Written under another name first, so the installer never reads half a file. */
    void Say(string name, string text) {
      var path = Path.Combine(talk, name);
      File.WriteAllText(path + ".part", text, new UnicodeEncoding(false, false));
      if (File.Exists(path)) File.Delete(path);
      File.Move(path + ".part", path);
    }

    // ---- moving ----

    void Frame(object sender, EventArgs e) {
      var t = Now; var s = t - stageAt;
      // Smooth while something moves; otherwise only often enough to blink.
      var pace = TimeSpan.FromMilliseconds(cardShown && s > 1.6 && stage != Stage.Installing ? 60 : 15);
      if (timer.Interval != pace) timer.Interval = pace;
      var passed = Math.Min(.1, t - last); last = t;
      if (stage == Stage.Installing) {
        shown = Math.Max(shown, shown + (measured - shown) * (1 - Math.Exp(-passed * 3.6)));
        if (cardShown) { if (stepText.Text != step) stepText.Text = step; }
        if (cardShown) { var now = ((int)(shown * 100)).ToString(CultureInfo.InvariantCulture) + "%"; if (percentText.Text != now) percentText.Text = now; }
      }
      heads.Clock = t;
      var away = stage == Stage.Leaving ? Look.Part(s, 0, still ? 0 : .35) : 0;
      heads.AnaUp = (still ? 1 : Look.Back(Look.Part(t, .1, .7))) * (1 - away * away);
      heads.BenUp = (still ? 1 : Look.Back(Look.Part(t, .4, 1.1))) * (1 - away * away);
      if (stage == Stage.Installing) heads.Reach = shown;
      if (stage == Stage.Ready) {
        heads.Reach = still ? 1 : Math.Min(1, heads.Reach + passed * 1.2);
        heads.Awake = still ? 1 : Look.Part(s, .2, .4); heads.Tight = still ? 1 : Look.Out(Look.Part(s, .2, .85)); heads.SinceReady = still ? -1 : s - .2;
      }
      if (stage == Stage.Failed) heads.Reach = Math.Max(0, heads.Reach - passed * 1.8);
      heads.Refresh();
      var wait = stage == Stage.Asking ? (still ? 0 : .9) : stage == Stage.Ready && !still ? .7 : .1;
      if (!cardShown && stage != Stage.Leaving && s >= wait) ShowCard();
      if (stage == Stage.Leaving && s >= (still ? 0 : .36)) { timer.Stop(); Close(); }
    }

    // ---- the cards ----

    static TextBlock Words(string text, double size, Color colour, bool strong) {
      return new TextBlock {Text = text, FontSize = size, Foreground = Look.Brush(colour), FontWeight = strong ? FontWeights.SemiBold : FontWeights.Normal,
        HorizontalAlignment = HorizontalAlignment.Center, TextAlignment = TextAlignment.Center, TextWrapping = TextWrapping.Wrap};
    }

    static ControlTemplate Shape(double radius, bool underline) {
      var border = new FrameworkElementFactory(typeof(Border));
      border.SetValue(Border.CornerRadiusProperty, new CornerRadius(radius));
      border.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Control.BackgroundProperty));
      border.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Control.PaddingProperty));
      var text = new FrameworkElementFactory(typeof(ContentPresenter));
      text.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
      text.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
      border.AppendChild(text);
      return new ControlTemplate(typeof(Button)) {VisualTree = border};
    }

    static Style Ring() {
      var ring = new FrameworkElementFactory(typeof(Border));
      ring.SetValue(Border.CornerRadiusProperty, new CornerRadius(11)); ring.SetValue(Border.BorderThicknessProperty, new Thickness(2));
      ring.SetValue(Border.BorderBrushProperty, Look.Brush(Look.Ink)); ring.SetValue(FrameworkElement.MarginProperty, new Thickness(-3));
      var s = new Style(); s.Setters.Add(new Setter(Control.TemplateProperty, new ControlTemplate {VisualTree = ring})); return s;
    }

    static Button Big(string text, Action press) {
      Brush normal = Look.Brush(Look.Blue), over = Look.Brush(Color.FromRgb(0x6B, 0xA1, 0xFF));
      var b = new Button {Content = text, FontSize = 15, FontWeight = FontWeights.SemiBold, Height = 40, Padding = new Thickness(26, 0, 26, 0), MinWidth = 130,
        Background = normal, Foreground = Look.Brush(Look.OnBlue), Template = Shape(9, false), Cursor = Cursors.Hand, IsDefault = true,
        HorizontalAlignment = HorizontalAlignment.Center, FocusVisualStyle = Ring()};
      b.MouseEnter += (s, e) => b.Background = over; b.MouseLeave += (s, e) => b.Background = normal;
      b.Click += (s, e) => press();
      return b;
    }

    static Button Small(string text, Action press) {
      Brush normal = Look.Brush(Look.Quiet), over = Look.Brush(Look.Ink);
      var b = new Button {Content = text, FontSize = 13, Padding = new Thickness(8, 4, 8, 4), Background = Brushes.Transparent, Foreground = normal,
        Template = Shape(6, true), Cursor = Cursors.Hand, FocusVisualStyle = Ring()};
      b.MouseEnter += (s, e) => b.Foreground = over; b.MouseLeave += (s, e) => b.Foreground = normal;
      b.Click += (s, e) => press();
      return b;
    }

    void ShowCard() {
      cardShown = true;
      UIElement inside; Button first = null; double bottom = 66, width = 280;
      if (stage == Stage.Asking) {
        var p = new StackPanel();
        p.Children.Add(Words("Install CrewSync?", 18, Look.Ink, true));
        note = Words("", 13, Look.Quiet, false); note.Margin = new Thickness(0, 4, 0, 0); p.Children.Add(note);
        install = first = Big("Install", Accept); first.Margin = new Thickness(0, 12, 0, 6); p.Children.Add(first);
        var row = new StackPanel {Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center};
        row.Children.Add(Small("Change folder", Change)); row.Children.Add(Small("Not now", Refuse)); p.Children.Add(row);
        folderText = Words("", 12, Look.Quiet, false); folderText.TextWrapping = TextWrapping.NoWrap; folderText.TextTrimming = TextTrimming.CharacterEllipsis;
        folderText.Visibility = Visibility.Collapsed; p.Children.Add(folderText);
        Note(); inside = p;
      } else if (stage == Stage.Installing) {
        var g = new Grid(); stepText = Words(step, 15, Look.Ink, true); stepText.HorizontalAlignment = HorizontalAlignment.Left;
        percentText = Words("0%", 15, Look.Quiet, false); percentText.HorizontalAlignment = HorizontalAlignment.Right;
        g.Children.Add(stepText); g.Children.Add(percentText); inside = g; bottom = 120; width = 240;
      } else {
        var bad = stage == Stage.Failed; var p = new StackPanel();
        p.Children.Add(Words(bad ? "That didn’t work" : "You’re both in", 18, Look.Ink, true));
        if (bad) { var why = Words("CrewSync could not be installed. Close it if it is open, then start this file again.", 13, Look.Quiet, false); why.Margin = new Thickness(0, 4, 0, 0); p.Children.Add(why); }
        first = Big(bad ? "Close" : "Open CrewSync", bad ? (Action)Leave : OpenApp); first.Margin = new Thickness(0, 12, 0, 0); p.Children.Add(first);
        if (!bad) { var later = Small("Later", Leave); later.HorizontalAlignment = HorizontalAlignment.Center; later.Margin = new Thickness(0, 6, 0, 0); p.Children.Add(later); }
        inside = p; bottom = bad ? 66 : 106; width = 250;
      }
      card = new Border {Background = Brushes.White, CornerRadius = new CornerRadius(14), Padding = new Thickness(20, 18, 20, stage == Stage.Asking || stage == Stage.Ready ? 12 : 18), Child = inside, Width = width,
        HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(0, 0, 0, bottom), SnapsToDevicePixels = true,
        Effect = new DropShadowEffect {BlurRadius = 24, ShadowDepth = 6, Direction = 270, Color = Look.Ink, Opacity = .3}};
      cards.Children.Add(card);
      if (!still) {
        var grow = new ScaleTransform(.9, .9); card.RenderTransformOrigin = new Point(.5, .8); card.RenderTransform = grow;
        var ease = new System.Windows.Media.Animation.BackEase {Amplitude = .3, EasingMode = System.Windows.Media.Animation.EasingMode.EaseOut};
        var a = new System.Windows.Media.Animation.DoubleAnimation(.9, 1, TimeSpan.FromMilliseconds(260)) {EasingFunction = ease};
        grow.BeginAnimation(ScaleTransform.ScaleXProperty, a); grow.BeginAnimation(ScaleTransform.ScaleYProperty, a);
        card.BeginAnimation(OpacityProperty, new System.Windows.Media.Animation.DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(140)));
      }
      if (first != null) first.Focus();
    }

    // ---- what the buttons do ----

    /** Is CrewSync running from the folder we are about to replace? The installer closes it, so say so first. */
    static bool Running(string folder) {
      foreach (var p in Process.GetProcesses()) {
        try { if (p.SessionId == Process.GetCurrentProcess().SessionId && p.MainModule.FileName.StartsWith(folder + "\\", StringComparison.OrdinalIgnoreCase)) return true; }
        catch (Exception) { /* not ours to look at */ }
      }
      return false;
    }

    void Note(string problem = null) {
      note.Text = problem ?? ""; note.Visibility = problem == null ? Visibility.Collapsed : Visibility.Visible;
      if (problem != null) return;
      var where = folder;
      ThreadPool.QueueUserWorkItem(_ => {
        if (!Running(where)) return;
        Dispatcher.BeginInvoke((Action)(() => { if (stage != Stage.Asking || folder != where) return; note.Text = "It’s open now, and will be closed first."; note.Visibility = Visibility.Visible; }));
      });
    }

    static bool CanWrite(string folder) {
      try {
        var at = folder; while (!Directory.Exists(at)) { at = Path.GetDirectoryName(at); if (at == null) return false; }
        var probe = Path.Combine(at, "crewsync-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(probe); Directory.Delete(probe); return true;
      } catch (Exception) { return false; }
    }

    void Change() {
      var picked = Folders.Pick(new WindowInteropHelper(this).Handle, folder);
      if (picked == null) return;
      // Its own folder inside the one they picked, so removing CrewSync later can't take their files along.
      if (!string.Equals(Path.GetFileName(picked), Path.GetFileName(original), StringComparison.OrdinalIgnoreCase)) picked = Path.Combine(picked, Path.GetFileName(original));
      if (!CanWrite(picked)) { Note("CrewSync can’t be put there. Pick another folder."); return; }
      folder = picked; folderText.Text = folder; folderText.ToolTip = folder; folderText.Visibility = Visibility.Visible; Note();
    }

    void Accept() {
      if (stage != Stage.Asking) return;
      Say("go.txt", folder); To(Stage.Installing); Topmost = false;
      var watch = new Thread(Watch) {IsBackground = true}; watch.Start();
    }

    void Refuse() { if (stage != Stage.Asking) return; Say("no.txt", ""); Leave(); }
    void Leave() { if (stage != Stage.Leaving) To(Stage.Leaving); }

    void OpenApp() {
      if (stage != Stage.Ready) return;
      try { Process.Start(new ProcessStartInfo(open) {UseShellExecute = true, WorkingDirectory = folder}); } catch (Exception) { /* its shortcut is there */ }
      Leave();
    }

    // ---- how far it is, measured from the files that have really landed ----

    static long Bytes(string folder) {
      long n = 0;
      try { foreach (var f in new DirectoryInfo(folder).EnumerateFiles("*", SearchOption.AllDirectories)) try { n += f.Length; } catch (IOException) { } }
      catch (Exception) { /* it is still being made */ }
      return n;
    }

    void Watch() {
      double all = Math.Max(1, size * 1024.0); var unpacked = false; var done = Path.Combine(talk, "done.txt"); var began = Now; var old = Bytes(folder);
      while (true) {
        if (File.Exists(done)) {
          open = File.ReadAllText(done, Encoding.Unicode).Trim('\uFEFF', '\r', '\n', ' '); measured = 1; step = "Adding shortcuts";
          while (shown < .97 && !still) Thread.Sleep(30);
          Dispatcher.BeginInvoke((Action)(() => { To(Stage.Ready); Topmost = true; Activate(); })); return;
        }
        if (installer == null || installer.HasExited) {
          if (File.Exists(done)) continue;
          Dispatcher.BeginInvoke((Action)(() => { To(Stage.Failed); Topmost = true; Activate(); })); return;
        }
        if (!unpacked) {
          var part = Bytes(Path.Combine(talk, "7z-out")) / all;
          if (part <= 0) { measured = .05 * (1 - Math.Exp(-(Now - began) / 4)); if (old > 0 && Bytes(folder) < old) step = "Removing the old one"; } else { step = "Copying the app"; measured = .05 + .7 * Math.Min(1, part); }
          unpacked = part > .985;
        } else {
          var part = Bytes(folder) / all; measured = .75 + .2 * Math.Min(1, part);
          if (part > .985) step = "Adding shortcuts";
        }
        Thread.Sleep(150);
      }
    }
  }

  /** Windows' own folder picker. */
  static class Folders {
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class Dialog { }
    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFileDialog {
      [PreserveSig] int Show(IntPtr owner);
      void SetFileTypes(uint n, IntPtr types); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i);
      void Advise(IntPtr events, out uint cookie); void Unadvise(uint cookie); void SetOptions(uint o); void GetOptions(out uint o);
      void SetDefaultFolder(IShellItem i); void SetFolder(IShellItem i); void GetFolder(out IShellItem i); void GetCurrentSelection(out IShellItem i);
      void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string s); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string s);
      void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string s); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
      void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string s); void GetResult(out IShellItem i);
    }
    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem {
      void BindToHandler(IntPtr a, ref Guid b, ref Guid c, out IntPtr d); void GetParent(out IShellItem i);
      void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr context, [In] ref Guid id, out IShellItem item);

    public static string Pick(IntPtr owner, string from) {
      var d = (IFileDialog)new Dialog(); uint o; d.GetOptions(out o); d.SetOptions(o | 0x20 | 0x40); // folders only, on a real drive
      d.SetTitle("Where should CrewSync go?");
      var at = from; while (at != null && !Directory.Exists(at)) at = Path.GetDirectoryName(at);
      if (at != null) try { var id = typeof(IShellItem).GUID; IShellItem i; SHCreateItemFromParsingName(at, IntPtr.Zero, ref id, out i); d.SetFolder(i); } catch (Exception) { /* it opens somewhere else */ }
      if (d.Show(owner) != 0) return null;
      IShellItem r; d.GetResult(out r); string name; r.GetDisplayName(0x80058000, out name); return name;
    }
  }

  static class Program {
    [STAThread] static int Main(string[] a) {
      if (a.Length < 4) return 2;
      // Never stand in the folder that is about to be replaced.
      Environment.CurrentDirectory = Path.GetTempPath();
      new Application {ShutdownMode = ShutdownMode.OnMainWindowClose}.Run(new PeekWindow(a[0], a[1].TrimEnd('\\'), long.Parse(a[2], CultureInfo.InvariantCulture), int.Parse(a[3], CultureInfo.InvariantCulture)));
      return 0;
    }
  }
}
