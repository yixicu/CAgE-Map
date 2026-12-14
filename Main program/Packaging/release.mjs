// Local release signing. Keep the private key and signing directory off GitHub.
import {readFileSync,writeFileSync,mkdirSync,existsSync,createReadStream} from 'node:fs';
import {join,resolve,basename} from 'node:path';
import {generateKeyPairSync,createPublicKey,createHash,sign} from 'node:crypto';
const root=resolve(import.meta.dirname,'../..');
const home=join(root,'Dependencies','ReleaseSigning');
const key=join(home,'release-private.pem');
const pub=join(import.meta.dirname,'release-key.xml');
const version=readFileSync(join(root,'Main program','Desktop','Cargo.toml'),'utf8').match(/^version = "(\d+\.\d+\.\d+)"/m)[1];
const file=`CAgE-Map-${version}-windows-x64-setup.exe`;
const manifest='CAgE-Map-windows-x64.json';
const xml=key=>{
    const {n,e}=createPublicKey(key).export({format:'jwk'});
    const encode=s=>Buffer.from(s,'base64url').toString('base64');
    return `<RSAKeyValue><Modulus>${encode(n)}</Modulus><Exponent>${encode(e)}</Exponent></RSAKeyValue>`;
};
if (process.argv[2]==='init') {
    if (existsSync(pub)||existsSync(key)) throw Error('Signing key already set. No replacement generated.');
    mkdirSync(home,{recursive:true});
    writeFileSync(join(home,'.gitignore'), '*\n');
    const {privateKey}=generateKeyPairSync('rsa',{modulusLength:3072,privateKeyEncoding:{type:'pkcs8',format:'pem'}});
    writeFileSync(key,privateKey,{flag:'wx',mode:0o600});
    writeFileSync(pub,xml(privateKey)+'\n',{flag:'wx'});
    console.log('Release verification key initialized');
} else if (process.argv[2]==='sign') {
    const dest=join(root,'Installer'),exe=join(dest,file);
    const privateKey=readFileSync(key);
    if (readFileSync(pub,'utf8').trim()!==xml(privateKey)) throw Error('Incorrect release key');
    const hash=createHash('sha256');
    let size=0;
    for await(const chunk of createReadStream(exe)) {size+=chunk.length;hash.update(chunk);}
    const sha256=hash.digest('hex');
    const message=`yixicu/CAgE-Map\n${version}\n${file}\n${size}\n${sha256}\n`;
    const signature=sign('RSA-SHA256',Buffer.from(message),privateKey).toString('base64');
    writeFileSync(join(dest,manifest),JSON.stringify({version,file,size,sha256,signature},null,2)+'\n');
    writeFileSync(exe+'.sha256',sha256+'  '+basename(exe)+'\n');
    console.log(file,size,sha256);
} else if (process.argv[2]==='version') console.log(version);
else throw Error('Choose init, version or sign');
