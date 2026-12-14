using System;
using System.Reflection;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;

internal class InstallerTest {
    static Type install;
    static string target;
    static void Assert(bool value,string message){if(!value)throw new Exception(message);}
    static object Call(string name,params object[] args){
        try{return install.GetMethod(name,BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,args);}
        catch(TargetInvocationException ex){throw ex.InnerException;}
    }
    static void Reject(Action attempt){
        try{attempt();}catch(IOException){return;}
        throw new Exception("Expected a refusal");
    }
    static void Apply(string external=null,bool update=false,bool remove=false){
        int previous=-1;
        Action<int> step=i=>{Assert(i>=previous&&i<=100,"progress");previous=i;};
        Call("Run",target,external,update,remove,step);
        Assert(previous==100,"setup incomplete");
    }
    static void Draw(Assembly asm,string dest) {
        var type=asm.GetType("Setup",true);
        var model=Activator.CreateInstance(type,BindingFlags.Instance|BindingFlags.NonPublic,null,new object[]{target,false},null);
        var window=(Window)type.GetField("Window",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(model);
        var root=(FrameworkElement)window.Content;
        root.Measure(new Size(672,594));
        root.Arrange(new Rect(0,0,672,594));
        root.UpdateLayout();
        var bitmap=new RenderTargetBitmap(672,594,96,96,PixelFormats.Pbgra32);
        var visual=new DrawingVisual();
        using(var c=visual.RenderOpen()){
            c.DrawRectangle(window.Background,null,new Rect(0,0,672,594));
            c.DrawRectangle(new VisualBrush(root),null,new Rect(0,0,672,594));
        }
        bitmap.Render(visual);
        var png=new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(bitmap));
        using(var file=File.Create(dest))png.Save(file);
        Assert(((Button)window.FindName("Go")).IsEnabled,"WebView2 detection");
        window.Close();
    }
    [STAThread] static int Main(string[] args) {
        try{
            var asm=Assembly.LoadFile(Path.GetFullPath(args[0]));
            install=asm.GetType("Install",true);
            target=Path.GetFullPath(args[1]);
            var parent=Directory.GetParent(target);
            Assert(parent.Name=="Test Scripts"&&Path.GetFileName(target).StartsWith("package-"),"isolated folder required");
            string program=Path.Combine(target,"CAgE Map.exe"),app=Path.Combine(target,"App");
            string version=Path.Combine(app,"version.txt"),credential=Path.Combine(target,"Libraries","personal","agent.json");
            string marker=Path.Combine(target,"Libraries","personal","marker.txt");
            string backup=Path.Combine(target,"Runtime","profile.txt");
            string bundled=Path.Combine(app,"node.exe"),external=Path.Combine(app,"node.path");
            var release=(string)Call("Text","version");
            if(args[2]=="first"){
                Assert(!Directory.Exists(target),"test library exists");
                using(var stream=asm.GetManifestResourceStream("payload"))
                using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)) {
                    foreach(var f in zip.Entries){
                        var n=f.FullName.ToLowerInvariant();
                        Assert((n.StartsWith("app/")||n=="cage map.exe")&&!n.Contains("test")&&!n.Contains("libraries")&&!n.Contains("node_modules")&&!n.Contains("release-private")&&!n.Contains("..")&&!n.EndsWith(".db"),n);
                    }
                    Console.WriteLine("Installer contains "+zip.Entries.Count+" program files");
                }
                Console.WriteLine("Runtime "+Call("WebView")+" / Node "+Call("Node",args[3]));
                Draw(asm,args[4]);
                Directory.CreateDirectory(target);
                var other=Path.Combine(target,"document.txt");
                File.WriteAllText(other,"Keep this");
                Reject(()=>Apply());
                Assert(File.ReadAllText(other)=="Keep this","unrelated folder");
                File.Delete(other);
                Apply();
                Assert(Call("Existing",target).ToString()==release&&File.Exists(bundled)&&!File.Exists(external),"included runtime");
                Assert(!File.Exists(credential)&&!Directory.Exists(Path.Combine(target,"Libraries")),"user data packaged");
                Directory.CreateDirectory(Path.GetDirectoryName(marker));
                Directory.CreateDirectory(Path.GetDirectoryName(backup));
                File.WriteAllText(marker,"map");File.WriteAllText(backup,"setting");
                Console.WriteLine("Fresh installation with bundled Node passed");
            }else{
                Assert(File.ReadAllText(marker)=="map"&&File.ReadAllText(backup)=="setting","missing marker");
                if(args[2]=="swap"){
                    var unknown=Path.Combine(app,"unrelated.md");
                    File.WriteAllText(unknown,"abc");
                    Reject(()=>Apply());
                    Assert(File.ReadAllText(unknown)=="abc","unknown file");
                    File.Delete(unknown);
                    var from=File.ReadAllText(version).Trim();
                    File.WriteAllText(version,"99.1.0");
                    Reject(()=>Apply());
                    Assert(File.ReadAllText(version)=="99.1.0","downgrade");
                    File.WriteAllText(version,from);
                    File.WriteAllText(Path.Combine(app,"Web","client","map.css"),"stale");
                    Apply(args[3],true);
                    Assert(!File.Exists(bundled)&&File.ReadAllText(external)==args[3]&&File.ReadAllText(version).Trim()==release,"updated");
                    Assert(new FileInfo(Path.Combine(app,"Web","client","map.css")).Length>2000,"changed program file not restored");
                    Assert((string)Call("Detect",target)==args[3],"reuse");
                    var failing=Path.Combine(target,"bad-staging");
                    Directory.CreateDirectory(Path.Combine(failing,"App"));
                    Reject(()=>Call("Swap",target,failing,true,false));
                    Assert(File.Exists(program)&&Call("Existing",target).ToString()==release,"program rollback");
                    Console.WriteLine("Upgrade from "+from+" to "+release+", external runtime, rollback and refusal checks passed");
                }else if(args[2]=="remove"){
                    Apply(null,false,true);
                    Assert(!File.Exists(program)&&!Directory.Exists(app),"removal");
                    Console.WriteLine("Removal preserved libraries and settings");
                }else throw new Exception("Unknown test");
                Assert(File.ReadAllText(marker)=="map"&&File.ReadAllText(backup)=="setting","changed data");
            }
            return 0;
        }catch(Exception e){Console.Error.WriteLine(e.GetBaseException());return 1;}
    }
}
