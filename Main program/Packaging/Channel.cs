using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Web.Script.Serialization;

// Public updates use release files directly. Only a private check uses the REST API.
public sealed class Channel {
    const string Releases="https://github.com/"+Release.Repo+"/releases/";
    const string Downloads=Releases+"download/v";
    public const string Page=Releases+"latest";
    public const string Api="https://api.github.com/repos/"+Release.Repo+"/releases/";
    public const string Latest=Api+"latest";
    public const string Manifest="CAgE-Map-windows-x64.json";
    public const string PublicManifest=Page+"/download/"+Manifest;
    public sealed class Asset {public long id {get;set;} public string name {get;set;}}
    public string tag_name {get;set;}
    public bool draft {get;set;}
    public bool prerelease {get;set;}
    public Asset[] assets {get;set;}
    public string AssetUrl(string name) {
        var match=(assets??new Asset[0]).Where(a=>a!=null&&a.name==name).ToArray();
        if(match.Length!=1||match[0].id<=0)throw new InvalidDataException("The release is incomplete. Contact the publisher.");
        return Api+"assets/"+match[0].id.ToString(CultureInfo.InvariantCulture);
    }
    public static Channel Parse(string text) {
        var c=new JavaScriptSerializer{MaxJsonLength=1048576}.Deserialize<Channel>(text);
        if(c==null||c.draft||c.prerelease||String.IsNullOrEmpty(c.tag_name))throw new InvalidDataException("No stable release found.");
        return c;
    }
    public string Installer(Release verified) {
        if(tag_name!="v"+verified.version)throw new InvalidDataException("The release tag does not match the signed version.");
        return AssetUrl(verified.file);
    }
    public static string PublicInstaller(Release verified,Uri taggedManifest) {
        // Pin the download even if Latest changes while the user is reading the prompt.
        var prefix=Downloads+verified.version+"/";
        if(taggedManifest!=null&&taggedManifest.GetLeftPart(UriPartial.Path)!=prefix+Manifest)
            throw new InvalidDataException("The release tag does not match the signed version.");
        return prefix+verified.file;
    }
    public static Release Check(string current,string token,out string installer) {
        var api=String.IsNullOrEmpty(token)?null:Parse(LatestJson(token));
        string json=null;
        var tagged=Fetch(api==null?PublicManifest:api.AssetUrl(Manifest),token,s=>json=Release.ReadManifest(s));
        var verified=Release.Check(json,current,Release.Resource("publicKey"));
        installer=null;
        if(verified!=null)installer=api==null?PublicInstaller(verified,tagged):api.Installer(verified);
        return verified;
    }
    public static bool Trusted(Uri uri) {
        return uri.Scheme=="https"&&uri.IsDefaultPort&&uri.UserInfo==""&&
            (uri.Host=="api.github.com"||uri.Host=="github.com"||uri.Host=="release-assets.githubusercontent.com"||
             uri.Host=="objects.githubusercontent.com"||uri.Host=="github-releases.githubusercontent.com");
    }
    public static bool Authorize(Uri uri,int step) {
        return step==0&&Trusted(uri)&&uri.AbsoluteUri.StartsWith(Api,StringComparison.Ordinal);
    }
    public static bool Allowed(Uri uri,int step,bool authenticated) {
        if(!Trusted(uri))return false;
        if(uri.Host=="api.github.com")return authenticated&&Authorize(uri,step);
        if(authenticated&&step==0)return false;
        if(uri.Host=="github.com")return uri.AbsoluteUri==PublicManifest||uri.AbsoluteUri.StartsWith(Downloads,StringComparison.Ordinal);
        return step>0;
    }
    public static string Failure(int code,WebHeaderCollection headers,bool authenticated) {
        if(code==429||(code==403&&(headers["X-RateLimit-Remaining"]=="0"||headers["Retry-After"]!=null))) {
            long reset;
            if(Int64.TryParse(headers["X-RateLimit-Reset"],out reset)&&reset>0&&reset<253402300799L)
                return "GitHub rate limit reached. Try again after "+DateTimeOffset.FromUnixTimeSeconds(reset).LocalDateTime.ToString("G")+".";
            return "GitHub rate limit reached. Try again later or open the release on GitHub.";
        }
        if(code==401||code==403||code==404)
            return authenticated?"Check the token and its read access to this repository. For public releases, uncheck Private repository.":
                "Could not open the public release file. Open GitHub to check the release or use a token for a private repository.";
        return "Could not reach GitHub. Check the network and try again.";
    }
    static string LatestJson(string token) {
        string json=null;
        Fetch(Latest,token,input=>{
            using(var reader=new StreamReader(input,Encoding.UTF8)){
                var buf=new char[1048577];
                int count=reader.ReadBlock(buf,0,buf.Length);
                if(count==buf.Length)throw new InvalidDataException("Release information too large.");
                json=new string(buf,0,count);
            }
        });
        return json;
    }
    public static Uri Fetch(string url,string token,Action<Stream> read) {
        Uri uri=new Uri(url);
        Uri tagged=null;
        for(int i=0;i<6&&Allowed(uri,i,!String.IsNullOrEmpty(token));i++) {
            if(uri.AbsoluteUri.StartsWith(Downloads,StringComparison.Ordinal))tagged=uri;
            var request=(HttpWebRequest)WebRequest.Create(uri);
            request.AllowAutoRedirect=false;
            request.UserAgent="CAgE-Map-Updates";
            request.Accept=url==Latest?"application/vnd.github+json":"application/octet-stream";
            request.Timeout=18000;request.ReadWriteTimeout=30000;
            if(Authorize(uri,i)){
                request.Headers["X-GitHub-Api-Version"]="2022-11-28";
                if(!String.IsNullOrEmpty(token))request.Headers[HttpRequestHeader.Authorization]="Bearer "+token;
            }
            using(var response=(HttpWebResponse)request.GetResponse()) {
                var code=(int)response.StatusCode;
                if(code>=300&&code<400&&response.Headers["Location"]!=null) {
                    uri=new Uri(uri,response.Headers["Location"]);continue;
                }
                if(code!=200)throw new InvalidDataException("Release unavailable.");
                using(var stream=response.GetResponseStream())read(stream);
                return tagged;
            }
        }
        throw new InvalidDataException("Unexpected redirect from GitHub.");
    }
}
