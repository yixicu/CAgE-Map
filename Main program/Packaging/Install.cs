using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

internal static class Install {
    internal const string Product="CAgE Map.exe";
    static readonly StringComparer Paths=StringComparer.OrdinalIgnoreCase;
    internal static string Text(string name) {
        using(var r=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(name)))return r.ReadToEnd().Trim();
    }
    internal static readonly string VersionText=Text("version");
    internal static string Location(string value) {
        if(String.IsNullOrWhiteSpace(value)||!Path.IsPathRooted(value)||value.StartsWith(@"\\")||value.Length<4||value[1]!=':'||value[2]!='\\')
            throw new IOException("Choose an absolute local folder.");
        var full=Path.GetFullPath(value).TrimEnd('\\');
        if(full.Length<4||full.Length>145||full.IndexOf(':',2)!=-1)throw new IOException("Choose a shorter local folder outside the drive root.");
        for(var p=new DirectoryInfo(full);p!=null;p=p.Parent) {
            if(p.Exists&&(p.Attributes&FileAttributes.ReparsePoint)!=0) throw new IOException("Choose a location without directory links.");
        }
        return full;
    }
    internal static string WebView() {
        foreach(var baseKey in new[]{Registry.LocalMachine,Registry.CurrentUser})
        foreach(var path in new[]{@"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients",@"SOFTWARE\Microsoft\EdgeUpdate\Clients"}) {
            using(var clients=baseKey.OpenSubKey(path)) {
                if(clients==null)continue;
                foreach(var key in clients.GetSubKeyNames()) using(var c=clients.OpenSubKey(key)) {
                    if(c==null||!(c.GetValue("name","") as string??"").Contains("WebView2"))continue;
                    var version=c.GetValue("pv","").ToString();
                    if(version.Length>0&&version!="0.0.0.0")return version;
                }
            }
        }
        return null;
    }
    internal static string Node(string path) {
        try {
            if(!Path.IsPathRooted(path)||!File.Exists(path)||!Paths.Equals(Path.GetFileName(path),"node.exe"))return null;
            var info=FileVersionInfo.GetVersionInfo(path);
            if(info.ProductName!="Node.js"||info.FileMajorPart!=24||info.FileMinorPart<19)return null;
            using(var bin=new BinaryReader(File.OpenRead(path))) {
                bin.BaseStream.Position=0x3c;
                bin.BaseStream.Position=bin.ReadInt32();
                if(bin.ReadInt32()!=0x4550||bin.ReadUInt16()!=0x8664)return null;
            }
            return info.FileVersion;
        }catch{return null;}
    }
    internal static string Detect(string root) {
        string saved=Path.Combine(root,"App","node.path");
        if(File.Exists(saved)) {
            var previous=File.ReadAllText(saved).Trim();
            if(Node(previous)!=null)return previous;
        }
        var locations=new List<string>((Environment.GetEnvironmentVariable("PATH")??"").Split(';'));
        locations.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs"));
        foreach(var s in locations) {
            var folder=s.Trim().Trim('"');
            if(folder.Length<3||folder[1]!=':'||folder[2]!='\\')continue;
            var p=Path.Combine(folder,"node.exe");
            if(Node(p)!=null)return p;
        }
        return null;
    }
    internal static Version Existing(string root) {
        string app=Path.Combine(root,"App"),exe=Path.Combine(root,Product);
        if(!File.Exists(exe)||!File.Exists(Path.Combine(app,"contents.sha256"))||!File.Exists(Path.Combine(app,"version.txt")))return null;
        if(FileVersionInfo.GetVersionInfo(exe).ProductName!="CAgE Map")return null;
        Version v;
        return Version.TryParse(File.ReadAllText(Path.Combine(app,"version.txt")).Trim(),out v)?v:null;
    }
    static void NoLinks(string dir,HashSet<string> allowed) {
        foreach(string file in Directory.EnumerateFileSystemEntries(dir)) {
            var attr=File.GetAttributes(file);
            if((attr&FileAttributes.ReparsePoint)!=0)throw new IOException("A linked item was found inside App. Nothing was replaced.");
            if((attr&FileAttributes.Directory)!=0)NoLinks(file,allowed);
            else if(!allowed.Contains(file)) throw new IOException("Move unrelated files outside App before continuing: "+Path.GetFileName(file));
        }
    }
    static string InFolder(string dir,string item) {
        var path=Path.GetFullPath(Path.Combine(dir,item));
        if(!path.StartsWith(dir+"\\",StringComparison.OrdinalIgnoreCase)||item.Contains(":")||item.Contains("..")||Path.IsPathRooted(item))
            throw new InvalidDataException("Invalid program entry.");
        return path;
    }
    static Dictionary<string,string> Inventory(string app) {
        var files=new Dictionary<string,string>(Paths);
        foreach(var line in File.ReadLines(Path.Combine(app,"contents.sha256"))) {
            if(line.Length<67||line.Substring(64,2)!="  ")throw new InvalidDataException("Invalid file list.");
            files.Add(InFolder(app,line.Substring(66)),line.Substring(0,64));
        }
        return files;
    }
    static void CheckOld(string root) {
        var app=Path.Combine(root,"App");
        var permitted=new HashSet<string>(Inventory(app).Keys,Paths);
        foreach(var n in new[]{"contents.sha256","node.exe","node.path"})permitted.Add(Path.Combine(app,n));
        if((File.GetAttributes(app)&FileAttributes.ReparsePoint)!=0)throw new IOException("App cannot be a folder link.");
        NoLinks(app,permitted);
    }
    static string Hash(string file) {
        using(var s=File.OpenRead(file))using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(s)).Replace("-","").ToLowerInvariant();
    }
    static void Extract(ZipArchiveEntry file,string root) {
        string path=InFolder(root,file.FullName);
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        file.ExtractToFile(path);
    }
    static void Prepare(string stage,string prior,string external,Action<int> report) {
        var app=Path.Combine(stage,"App");
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
        using(var archive=new ZipArchive(stream,ZipArchiveMode.Read)) {
            Extract(archive.GetEntry("App/contents.sha256"),stage);
            var files=Inventory(app);
            files.Add(Path.Combine(stage,Product),Text("desktopHash"));
            if(external==null) files.Add(Path.Combine(app,"node.exe"),Text("nodeHash"));
            else File.WriteAllText(Path.Combine(app,"node.path"),external,new UTF8Encoding(false));
            int done=0;
            foreach(var pair in files) {
                var name=pair.Key.Substring(stage.Length+1).Replace('\\','/');
                var old=prior==null?null:InFolder(prior,name);
                if(old!=null&&File.Exists(old)&&Hash(old)==pair.Value) {
                    Directory.CreateDirectory(Path.GetDirectoryName(pair.Key));
                    File.Copy(old,pair.Key);
                } else Extract(archive.GetEntry(name),stage);
                if(Hash(pair.Key)!=pair.Value)throw new InvalidDataException("Verification failed for "+name);
                report(++done*90/files.Count);
            }
            if(Existing(stage)==null||Existing(stage)!=new Version(VersionText)) throw new InvalidDataException("Incomplete program files.");
        }
        var node=external??Path.Combine(app,"node.exe");
        if(Node(node)==null)throw new IOException("Select Node.js 24.19 or newer in the 24.x x64 series.");
        var probe=new ProcessStartInfo(node,"-e \"require('./Engine/win32-x64.node');require('node:sqlite');if(process.arch!=='x64'||process.versions.node.split('.')[0]!=='24')process.exit(1)\"") {
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=app
        };
        probe.EnvironmentVariables.Remove("NODE_OPTIONS");probe.EnvironmentVariables.Remove("NODE_PATH");
        probe.EnvironmentVariables["NODE_DISABLE_COMPILE_CACHE"]="1";
        probe.EnvironmentVariables["TEMP"]=probe.EnvironmentVariables["TMP"]=stage;
        using(var p=Process.Start(probe)) {
            if(!p.WaitForExit(15000)){p.Kill();throw new IOException("Runtime check timed out.");}
            if(p.ExitCode!=0)throw new IOException("Runtime check failed. Choose the included Node.js runtime.");
        }
    }
    static void CloseRunning(string root,bool requestClose) {
        foreach(var p in Process.GetProcessesByName("CAgE Map")) using(p) {
            string path;
            try {path=p.MainModule.FileName;}catch{continue;}
            if(!Paths.Equals(path,Path.Combine(root,Product)))continue;
            if(!requestClose||!p.CloseMainWindow()||!p.WaitForExit(15000))
                throw new IOException("Save your work and close this copy of CAgE Map before continuing.");
        }
        if(File.Exists(Path.Combine(root,"Libraries","personal","agent.json"))) {
            // A stale credential after a crash is harmless. Only a live library lock blocks setup.
            var wb=Path.Combine(root,"Runtime","Desktop","service.log");
            if(File.Exists(wb))using(File.Open(wb,FileMode.Open,FileAccess.Read,FileShare.None)){}
        }
    }
    // Swap only the program and its launcher. Never move or delete the library or profile.
    internal static void Swap(string root,string stage,bool old,bool remove) {
        string previous=Path.Combine(stage,"previous");
        Directory.CreateDirectory(previous);
        string oldApp=Path.Combine(root,"App"),oldExe=Path.Combine(root,Product);
        string nextApp=Path.Combine(stage,"App"),nextExe=Path.Combine(stage,Product);
        string savedApp=Path.Combine(previous,"App"),savedExe=Path.Combine(previous,Product);
        bool movedApp=false;
        try {
            if(old){File.Move(oldExe,savedExe);Directory.Move(oldApp,savedApp);}
            if(!remove){Directory.Move(nextApp,oldApp);movedApp=true;File.Move(nextExe,oldExe);}
        } catch {
            if(movedApp)Directory.Move(oldApp,nextApp);
            if(Directory.Exists(savedApp))Directory.Move(savedApp,oldApp);
            if(File.Exists(savedExe))File.Move(savedExe,oldExe);
            throw;
        }
    }
    internal static void Run(string folder,string external,bool upgrade,bool remove,Action<int> report) {
        string root=Location(folder);
        var current=Existing(root);
        if((remove||upgrade)&&current==null)throw new IOException("Select an installed copy of CAgE Map.");
        if(current!=null&&current>new Version(VersionText)&&!remove)throw new IOException("A newer version is already installed.");
        if(current==null&&Directory.Exists(root)&&Directory.EnumerateFileSystemEntries(root).Any(f=>!new[]{"Libraries","Runtime"}.Contains(Path.GetFileName(f),Paths)))
            throw new IOException("Choose an empty folder or an existing CAgE Map installation.");
        if(!remove&&WebView()==null)throw new IOException("Microsoft Edge WebView2 Runtime is required. Setup will not change system components.");
        if(!remove&&external!=null) {
            external=Path.GetFullPath(external);
            if(Node(external)==null||external.StartsWith(Path.Combine(root,"App")+"\\",StringComparison.OrdinalIgnoreCase))
                throw new IOException("Select a compatible external Node.js runtime, or use the included one.");
        }
        if(current!=null)CheckOld(root);
        if(!remove)Directory.CreateDirectory(root);
        string stage=Path.Combine(root,".setup-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        bool committed=false;
        try {
            if(!remove)Prepare(stage,current==null?null:root,external,report);
            if(current!=null){CloseRunning(root,upgrade);CheckOld(root);}
            report(95);
            Swap(root,stage,current!=null,remove);
            committed=true;
            report(100);
        } finally {
            // Leave any unrecovered previous application intact if rollback itself failed.
            if(committed||!Directory.Exists(Path.Combine(stage,"previous"))||!Directory.EnumerateFileSystemEntries(Path.Combine(stage,"previous")).Any()) {
                try {Directory.Delete(stage,true);}catch(IOException){}catch(UnauthorizedAccessException){}
            }
        }
    }
}
