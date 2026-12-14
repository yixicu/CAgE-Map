using System;
using System.IO;
using System.Net;
using System.Text;
using System.Security.Cryptography;
using System.Web.Script.Serialization;

class UpdateTest {
    static void Require(bool value) {if(!value)throw new Exception("Update check failed");}
    static void Refuse(Action run) {
        try {run();}catch(InvalidDataException){return;}
        throw new Exception("Invalid update accepted");
    }
    static void Main(string[] args) {
        if(args.Length==2) {
            var manifest=Release.Check(File.ReadAllText(args[0]),"0.0.0",Release.Resource("publicKey"));
            using(var input=File.OpenRead(args[1]))
            using(var sha=SHA256.Create()) Require(manifest.size==input.Length&&manifest.sha256==BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant());
            Console.WriteLine("Verified the signed release against the actual installer.");return;
        }
        byte[] body=Encoding.UTF8.GetBytes("offline sample");
        string v="0.10.0",file="CAgE-Map-"+v+"-windows-x64-setup.exe";
        string digest;
        using(var hash=SHA256.Create())digest=BitConverter.ToString(hash.ComputeHash(body)).Replace("-","").ToLowerInvariant();
        string pub,json;
        using(var rsa=new RSACryptoServiceProvider(2048,new CspParameters(24){Flags=CspProviderFlags.CreateEphemeralKey})) {
            rsa.PersistKeyInCsp=false;
            pub=rsa.ToXmlString(false);
            var signed=Encoding.UTF8.GetBytes("yixicu/CAgE-Map\n"+v+"\n"+file+"\n"+body.Length+"\n"+digest+"\n");
            json=new JavaScriptSerializer().Serialize(new {version=v,file=file,size=body.Length,sha256=digest,signature=Convert.ToBase64String(rsa.SignData(signed,"SHA256"))});
        }
        var release=Release.Check(json,"0.9.9",pub);
        Require(release.version==v);
        const string downloads="https://github.com/yixicu/CAgE-Map/releases/download/";
        var direct=new Uri(Channel.PublicManifest);
        var tagged=new Uri(downloads+"v"+v+"/"+Channel.Manifest);
        var cdn=new Uri("https://release-assets.githubusercontent.com/example");
        Require(direct.AbsoluteUri=="https://github.com/yixicu/CAgE-Map/releases/latest/download/CAgE-Map-windows-x64.json");
        Require(Channel.Allowed(direct,0,false)&&Channel.Allowed(tagged,1,false)&&Channel.Allowed(cdn,2,false));
        var pinned=Channel.PublicInstaller(release,tagged);
        Require(pinned==downloads+"v"+v+"/"+file&&Channel.Allowed(new Uri(pinned),0,false));
        Refuse(()=>Channel.PublicInstaller(release,new Uri(downloads+"v1.0.0/"+Channel.Manifest)));
        Require(!Channel.Allowed(new Uri(Channel.Latest),0,false)&&!Channel.Allowed(new Uri(Channel.Latest),1,false));
        Require(!Channel.Allowed(direct,0,true)&&!Channel.Allowed(cdn,0,false));
        Require(!Channel.Allowed(new Uri("https://github.com/other/repo/releases/download/v1/a"),1,false));
        Require(!Channel.Allowed(new Uri("https://release-assets.githubusercontent.com.example.org/a"),2,false));
        Require(Channel.Allowed(new Uri(Channel.Latest),0,true)&&Channel.Allowed(cdn,1,true));
        var headers=new WebHeaderCollection {{"X-RateLimit-Remaining","0"},{"X-RateLimit-Reset","1797262000"}};
        Require(Channel.Failure(403,headers,true).Contains("limit")&&Channel.Failure(403,headers,true).Contains("after"));
        Require(Channel.Failure(429,new WebHeaderCollection(),false).Contains("limit"));
        Require(Channel.Failure(404,new WebHeaderCollection(),false).Contains("public"));
        Require(!Channel.Failure(403,new WebHeaderCollection(),true).Contains("limit"));
        var metadata=new JavaScriptSerializer().Serialize(new {tag_name="v"+v,draft=false,prerelease=false,
            assets=new[]{new {name=Channel.Manifest,id=123L},new {name=file,id=12345678901L}}});
        var channel=Channel.Parse(metadata);
        Require(channel.AssetUrl(Channel.Manifest)==Channel.Api+"assets/123");
        Require(channel.Installer(release)==Channel.Api+"assets/12345678901");
        Refuse(()=>Channel.Parse(metadata.Replace("false","true")));
        Refuse(()=>Channel.Parse(metadata.Replace("v"+v,"v1.0.0")).Installer(release));
        Refuse(()=>channel.AssetUrl("missing.exe"));
        Refuse(()=>Channel.Parse(metadata.Replace(file,Channel.Manifest)).AssetUrl(Channel.Manifest));
        Require(Channel.Authorize(new Uri(Channel.Latest),0));
        Require(!Channel.Authorize(new Uri(Channel.Latest),1));
        Require(!Channel.Authorize(new Uri("https://api.github.com/repos/other/project/releases/latest"),0));
        Require(!Channel.Authorize(new Uri("https://release-assets.githubusercontent.com/a"),1));
        Require(Release.Check(json,"0.10.0",pub)==null&&Release.Check(json,"0.11.0",pub)==null);
        Refuse(()=>Release.Check(json.Replace(v,"0.10.1"),"0.9.9",pub));
        Refuse(()=>Release.Check(json.Replace(file,"../other.exe"),"0.9.9",pub));
        Require(!Channel.Trusted(new Uri("https://github.com.example.com"))&&!Channel.Trusted(new Uri("http://github.com")));
        Require(Channel.Trusted(new Uri(Channel.Latest)));
        Refuse(()=>Release.ReadManifest(new MemoryStream(new byte[9000])));
        Action<byte[]> save=data=>{
            var path=Path.Combine(Path.GetTempPath(),"release-check-"+Guid.NewGuid().ToString("N"));
            try {release.Save(new MemoryStream(data),path,n=>{});}
            finally {if(File.Exists(path))File.Delete(path);}
        };
        save(body);body[1]^=1;
        Refuse(()=>save(body));Refuse(()=>save(new byte[3]));Refuse(()=>save(new byte[100]));
        Console.WriteLine("Public direct links, private API, redirects, rate limits, signatures, versions and file integrity passed.");
    }
}
