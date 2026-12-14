using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;

public sealed class Release {
    public const string Repo="yixicu/CAgE-Map";
    public string version {get;set;}
    public string file {get;set;}
    public string sha256 {get;set;}
    public long size {get;set;}
    public string signature {get;set;}
    public static string Resource(string name) {
        using(var r=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(name))) return r.ReadToEnd().Trim();
    }
    public static Release Check(string json,string current,string publicKey) {
        var r=new JavaScriptSerializer{MaxJsonLength=8192}.Deserialize<Release>(json);
        if (r==null||!Regex.IsMatch(r.version??"",@"\A(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\z")
            ||r.file!="CAgE-Map-"+r.version+"-windows-x64-setup.exe"||r.size<1||r.size>536870912
            ||!Regex.IsMatch(r.sha256??"",@"\A[a-f0-9]{64}\z")) throw new InvalidDataException("Invalid release information.");
        var msg=Repo+"\n"+r.version+"\n"+r.file+"\n"+r.size.ToString(CultureInfo.InvariantCulture)+"\n"+r.sha256+"\n";
        using(var rsa=new RSACryptoServiceProvider(new CspParameters(24){Flags=CspProviderFlags.CreateEphemeralKey})) {
            rsa.PersistKeyInCsp=false;
            rsa.FromXmlString(publicKey);
            if(!rsa.VerifyData(Encoding.UTF8.GetBytes(msg),"SHA256",Convert.FromBase64String(r.signature)))
                throw new InvalidDataException("The release signature did not match. Nothing was installed.");
        }
        return new Version(r.version)>new Version(current)?r:null;
    }
    public static string ReadManifest(Stream input) {
        var bytes=new byte[8193];
        int n=0,got;
        while(n<bytes.Length&&(got=input.Read(bytes,n,bytes.Length-n))>0) n+=got;
        if(n==bytes.Length) throw new InvalidDataException("Invalid release information.");
        return Encoding.UTF8.GetString(bytes,0,n);
    }
    public void Save(Stream input,string target,Action<double> progress) {
        using(var save=new FileStream(target,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)) {
            var buf=new byte[131072];long total=0;int n,last=-1;
            while((n=input.Read(buf,0,buf.Length))>0) {
                total+=n;
                if(total>size) throw new InvalidDataException("Update size mismatch.");
                save.Write(buf,0,n);
                int percent=(int)(100*total/size);
                if(percent!=last) progress(last=percent);
            }
            save.Position=0;
            using(var hash=SHA256.Create()) {
                if(total!=size||BitConverter.ToString(hash.ComputeHash(save)).Replace("-","").ToLowerInvariant()!=sha256)
                    throw new InvalidDataException("The installer failed verification. No changes were made.");
            }
        }
    }
}

public static class Updates {
    static string root=Directory.GetParent(AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\')).FullName;
    static string current=Release.Resource("version");
    static Window window;
    static Button button;
    static TextBlock status;
    static ProgressBar progress;
    static CheckBox privateRepo;
    static PasswordBox access;
    static Release pending;
    static string asset;
    static bool installing;

    [STAThread] static void Main() {
        bool first;
        using(var guard=new Mutex(true,@"Local\CAgE.Map.Updates",out first)) {
            if(!first)return;
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            var panel=new StackPanel{Margin=new Thickness(26)};
            window=new Window{Title="CAgE Map   ·   Updates",Width=480,SizeToContent=SizeToContent.Height,
                ResizeMode=ResizeMode.NoResize,WindowStartupLocation=WindowStartupLocation.CenterScreen,Content=panel,
                Background=Brushes.White,FontFamily=new FontFamily("Segoe UI"),FontSize=14,
                Icon=BitmapFrame.Create(new Uri(Path.Combine(root,"App","M42-knowledge-graph.ico")))};
            panel.Children.Add(new TextBlock{Text="CAgE Map   "+current,FontSize=23,FontWeight=FontWeights.SemiBold,Foreground=Brushes.MidnightBlue});
            panel.Children.Add(new TextBlock{Text="yixicu/CAgE-Map   ·   Stable",Margin=new Thickness(0,3,0,14)});
            privateRepo=new CheckBox{Content="Private repository"};
            panel.Children.Add(privateRepo);
            access=new PasswordBox{Padding=new Thickness(7),MaxLength=512,Margin=new Thickness(0,7,0,0),Visibility=Visibility.Collapsed};
            System.Windows.Automation.AutomationProperties.SetName(access,"GitHub token");
            panel.Children.Add(access);
            status=new TextBlock{TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,14,0,18)};
            const string ready="Updates replace program files only. Your maps and settings stay in place.";
            status.Text=ready;
            privateRepo.Checked+=(s,e)=>{
                access.Visibility=Visibility.Visible;
                status.Text="Enter a GitHub token with read-only Contents access to this repository. It stays in this window only.";
                access.Focus();
            };
            privateRepo.Unchecked+=(s,e)=>{access.Clear();access.Visibility=Visibility.Collapsed;status.Text=ready;};
            panel.Children.Add(status);
            progress=new ProgressBar{Height=4,Foreground=Brushes.SlateBlue};
            panel.Children.Add(progress);
            var actions=new StackPanel{Orientation=Orientation.Horizontal,HorizontalAlignment=HorizontalAlignment.Right,Margin=new Thickness(0,18,0,0)};
            var browser=new Button{Content="Open on GitHub",Padding=new Thickness(15,6,15,6)};
            browser.Click+=(s,e)=>{
                try{Process.Start(new ProcessStartInfo(Channel.Page){UseShellExecute=true});}
                catch{status.Text=Channel.Page;}
            };
            button=new Button{Content="Check for updates",Padding=new Thickness(15,6,15,6),Margin=new Thickness(10,0,0,0)};
            actions.Children.Add(browser);
            actions.Children.Add(button);
            panel.Children.Add(actions);
            button.Click+=(s,e)=>Run();
            window.Closed+=(s,e)=>access.Clear();
            window.Closing+=(s,e)=>e.Cancel=installing;
            new Application().Run(window);
        }
    }
    static async void Run() {
        string token=privateRepo.IsChecked==true?access.Password.Trim():"";
        if(privateRepo.IsChecked==true&&token.Length==0){
            status.Text="Enter a read-only token or clear Private repository to check public releases.";
            access.Focus();return;
        }
        button.IsEnabled=access.IsEnabled=privateRepo.IsEnabled=false;
        try {
            if(pending==null) {
                status.Text="Checking stable releases on GitHub…";
                progress.IsIndeterminate=true;
                pending=await Task.Run(()=>Channel.Check(current,token,out asset));
                status.Text=pending==null?"CAgE Map "+current+" is up to date.":
                    "Version "+pending.version+" is available. Save your work before continuing. Setup will close and reopen CAgE Map. Your libraries will stay in place.";
                if(pending!=null)button.Content="Download and update";
            } else {
                installing=true;
                status.Text="Downloading and verifying "+pending.version+"…";
                string folder=Path.Combine(root,"Runtime","Updates");
                Directory.CreateDirectory(folder);
                var target=Path.Combine(folder,"CAgE-Map-setup.exe");
                var partial=Path.Combine(folder,Guid.NewGuid().ToString("N")+".part");
                try {
                    await Task.Run(()=>Channel.Fetch(asset,token,s=>pending.Save(s,partial,v=>window.Dispatcher.Invoke(()=>{progress.Value=v;}))));
                    // Retain at most one verified package, even if setup is cancelled.
                    if(File.Exists(target))File.Replace(partial,target,null);
                    else File.Move(partial,target);
                    Process.Start(new ProcessStartInfo(target,"--upgrade \""+root+"\""){WorkingDirectory=folder,UseShellExecute=false});
                } catch { if(File.Exists(partial)) File.Delete(partial);throw; }
                installing=false;window.Close();
            }
        } catch(WebException e) {
            var response=e.Response as HttpWebResponse;
            using(response) {
                status.Text=response==null?"Could not reach GitHub. Check the network and try again.":
                    Channel.Failure((int)response.StatusCode,response.Headers,token.Length>0);
            }
        } catch(InvalidDataException e){status.Text=e.Message;}
        catch(Exception){status.Text="Could not verify or start the update. Check the release and try again.";}
        finally {
            token=null;
            if(installing)pending=null;
            if(pending==null){access.Clear();button.Content="Check again";}
            progress.IsIndeterminate=false;
            button.IsEnabled=true;
            access.IsEnabled=privateRepo.IsEnabled=pending==null;
            installing=false;
        }
    }
}
