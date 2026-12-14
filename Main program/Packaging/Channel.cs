using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Web.Script.Serialization;

// Only numeric asset IDs from the configured repository are accepted.
// Never follow a download URL from the manifest or send credentials to a redirect.
public sealed class Channel {
    public const string Page="https://github.com/"+Release.Repo+"/releases/latest";
    public const string Api="https://api.github.com/repos/"+Release.Repo+"/releases/";
    public const string Latest=Api+"latest";
    public const string Manifest="CAgE-Map-windows-x64.json";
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
    public static bool Trusted(Uri uri) {
        return uri.Scheme=="https"&&uri.IsDefaultPort&&uri.UserInfo==""&&
            (uri.Host=="api.github.com"||uri.Host=="github.com"||uri.Host=="release-assets.githubusercontent.com"||
             uri.Host=="objects.githubusercontent.com"||uri.Host=="github-releases.githubusercontent.com");
    }
    public static bool Authorize(Uri uri,int step) {
        return step==0&&Trusted(uri)&&uri.AbsoluteUri.StartsWith(Api,StringComparison.Ordinal);
    }
    public static string LatestJson(string token) {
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
    public static void Fetch(string url,string token,Action<Stream> read) {
        Uri uri=new Uri(url);
        if(!Authorize(uri,0))throw new InvalidDataException("Unexpected GitHub endpoint.");
        for(int i=0;i<6&&Trusted(uri);i++) {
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
                return;
            }
        }
        throw new InvalidDataException("Unexpected redirect from GitHub.");
    }
}
