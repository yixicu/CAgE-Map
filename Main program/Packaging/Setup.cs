using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Forms=System.Windows.Forms;

internal sealed class Setup {
    internal Window Window;
    TextBox folder,node;
    Button go,cancel,remove;
    RadioButton reuse,bundled;
    TextBlock status;
    ProgressBar progress;
    bool busy,upgrade,done,opened;
    string web;

    T Get<T>(string name) where T:FrameworkElement {return (T)Window.FindName(name);}
    void Say(string message,bool error=false) {
        status.Foreground=error?Brushes.Firebrick:Brushes.DarkSlateBlue;
        status.Text=message;
    }
    internal Setup(string target,bool updating) {
        upgrade=updating;
        var assembly=Assembly.GetExecutingAssembly();
        using(var stream=assembly.GetManifestResourceStream("Setup.xaml"))
            Window=(Window)XamlReader.Load(stream);
        using(var stream=assembly.GetManifestResourceStream("logo")) {
            var frames=BitmapDecoder.Create(stream,BitmapCreateOptions.PreservePixelFormat,BitmapCacheOption.OnLoad).Frames;
            var img=frames[0];
            foreach(var frame in frames)if(frame.PixelWidth>img.PixelWidth)img=frame;
            Get<Image>("Brand").Source=Window.Icon=img;
        }
        Get<TextBlock>("Build").Text="Version "+Install.VersionText+"    ·    Windows x64";
        folder=Get<TextBox>("Folder");node=Get<TextBox>("NodeFile");
        reuse=Get<RadioButton>("Reuse");bundled=Get<RadioButton>("Bundled");
        go=Get<Button>("Go");cancel=Get<Button>("Cancel");remove=Get<Button>("Remove");
        progress=Get<ProgressBar>("Progress");status=Get<TextBlock>("Status");
        web=Install.WebView();
        var view=Get<TextBlock>("WebView");
        view.Text=web==null?"Required":"Detected   ·   "+web;
        if(web==null)view.Foreground=Brushes.Firebrick;
        folder.Text=target;
        folder.IsReadOnly=updating;
        var browse=Get<Button>("Browse");
        browse.Visibility=updating?Visibility.Collapsed:Visibility.Visible;
        browse.Click+=(s,e)=>{
            using(var pick=new Forms.FolderBrowserDialog{Description="Choose the CAgE Map installation folder",SelectedPath=folder.Text}) {
                if(pick.ShowDialog()==Forms.DialogResult.OK)folder.Text=pick.SelectedPath;
            }
        };
        Get<Button>("FindNode").Click+=(s,e)=>{
            var pick=new Microsoft.Win32.OpenFileDialog{Title="Select Node.js 24.19 or later in the 24.x series (x64)",Filter="Node.js|node.exe",RestoreDirectory=true};
            if(pick.ShowDialog(Window)==true)node.Text=pick.FileName;
        };
        reuse.Checked+=(s,e)=>Get<DockPanel>("NodeRow").Visibility=Visibility.Visible;
        bundled.Checked+=(s,e)=>Get<DockPanel>("NodeRow").Visibility=Visibility.Collapsed;
        folder.TextChanged+=(s,e)=>Refresh();
        Window.Closing+=(s,e)=>e.Cancel=busy;
        cancel.Click+=(s,e)=>Window.Close();
        go.Click+=(s,e)=>{if(done)Launch();else Apply(false);};
        remove.Click+=(s,e)=>{
            if(MessageBox.Show(Window,"Remove the app from this folder?\n\n"+folder.Text+"\n\nYour maps and settings will stay here.","Remove CAgE Map",MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)==MessageBoxResult.Yes)
                Apply(true);
        };
        Refresh();
    }
    void Refresh() {
        try {
            var path=Install.Location(folder.Text);
            var installed=Install.Existing(path);
            var updating=installed!=null&&installed<new Version(Install.VersionText);
            Get<TextBlock>("Mode").Text=installed==null?"Setup":"Installed  "+installed;
            go.Content=upgrade?"Update and reopen":installed==null?"Install":updating?"Update":"Repair";
            remove.Visibility=installed!=null&&!upgrade?Visibility.Visible:Visibility.Collapsed;
            var detected=Install.Detect(path);
            node.Text=detected??"";
            if(detected==null||(installed!=null&&File.Exists(Path.Combine(path,"App","node.exe"))))bundled.IsChecked=true;
            else reuse.IsChecked=true;
            go.IsEnabled=web!=null;
            if(web==null)Say("Microsoft Edge WebView2 Runtime is required. Setup does not install system components.",true);
            else if(upgrade)Say("Save your work. Setup will close this copy and reopen it after the update.");
            else if(installed!=null)Say("Close CAgE Map before continuing. Setup will keep your libraries and settings.");
            else Say("No system changes, startup services or background update checks.");
        } catch(Exception e){go.IsEnabled=false;remove.Visibility=Visibility.Collapsed;Say(e.Message,true);}
    }
    async void Apply(bool deleting) {
        if(busy||done)return;
        busy=true;
        var path=folder.Text;
        var external=reuse.IsChecked==true?node.Text.Trim().Trim('"'):null;
        var choices=Get<StackPanel>("Choices");
        choices.IsEnabled=go.IsEnabled=remove.IsEnabled=cancel.IsEnabled=false;
        progress.Value=0;
        progress.Visibility=Visibility.Visible;
        Say(deleting?"Removing the program…":"Preparing and checking program files…");
        try {
            int last=0;
            await Task.Run(()=>Install.Run(path,external,upgrade,deleting,n=>{
                if(last==n)return;
                Window.Dispatcher.Invoke(new Action(()=>{progress.Value=n;if(n==95)Say("Finishing…");}));
                last=n;
            }));
            done=true;
            remove.Visibility=Visibility.Collapsed;
            go.Visibility=deleting?Visibility.Collapsed:Visibility.Visible;
            go.Content="Open CAgE Map";
            cancel.Content="Close";
            Get<TextBlock>("Mode").Text=deleting?"Removed":"Ready";
            Say(deleting?"Program removed. Libraries and settings are still in this folder.":"CAgE Map is ready. Open it here or run CAgE Map.exe in the selected folder.");
        }catch(Exception e){
            progress.Visibility=Visibility.Collapsed;
            choices.IsEnabled=true;
            Say(e.Message,true);
        }finally{
            busy=false;
            go.IsEnabled=cancel.IsEnabled=remove.IsEnabled=true;
        }
        if(done&&upgrade&&!deleting)Launch();
    }
    void Launch() {
        if(opened)return;
        try {
            var root=Install.Location(folder.Text);
            Process.Start(new ProcessStartInfo(Path.Combine(root,Install.Product)){UseShellExecute=false,WorkingDirectory=root});
            opened=true;
            Window.Close();
        }catch(Exception e){Say(e.Message,true);}
    }
    [STAThread] static void Main(string[] args) {
        bool first;
        using(var guard=new Mutex(true,@"Local\CAgE.Map.Setup",out first)) {
            if(!first){MessageBox.Show("Setup is already open.","CAgE Map");return;}
            try {
                var upgrade=args.Length==2&&args[0]=="--upgrade";
                var path=upgrade?args[1]:Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"CAgE Map");
                var app=new Application();
                app.Run(new Setup(path,upgrade).Window);
            }catch(Exception e){MessageBox.Show(e.GetBaseException().Message,"CAgE Map Setup");}
        }
    }
}
