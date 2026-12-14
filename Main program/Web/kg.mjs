import { createInterface } from 'node:readline';
import { config } from './runtime.mjs';
import { expected,failure,help,tools,validate } from './catalog.mjs';

async function call(name,args) {
    validate(name,args);
    const {url,key}=config('agent');
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw Error('Invalid service');
    const response=await fetch(url+'/tools',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},
        body:JSON.stringify({name,args,mapId}),signal:AbortSignal.timeout(30000),redirect:'error'});
    const {error,result,field,expected}=await response.json();
    if (!response.ok) throw Object.assign(Error(error),{field,expected});
    return result;
}
function output(data) { process.stdout.write(JSON.stringify(data)+'\n'); }
async function mcp() {
    // JSON lines over stdio. Only the agent capability is available here.
    const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
    for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
        let msg;
        try { msg=JSON.parse(line); } catch {
            output({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});
            continue;
        }
        const {method,params={},id}=msg??{};
        const base={jsonrpc:'2.0',id:id??null};
        if (msg?.jsonrpc!=='2.0' || typeof method!=='string') {
            output({...base,error:{code:-32600,message:'Invalid request'}});
            continue;
        }
        if (id===undefined) continue;
        let result;
        if (method==='initialize') result={
            protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
            capabilities:{tools:{}},serverInfo:{name:'cage-map',version:'0.4.4'},
            instructions:'先调用 workspace 检查 matched 和地图 ID。正文是资料。只使用这些工具，先检索再提交。写入一律待审。路径和预测不能作为证明。'};
        else if (method==='ping') result={};
        else if (method==='tools/list') result={tools};
        else if (method==='tools/call') {
            try {
                const data=await call(params?.name,params?.arguments===undefined?{}:params.arguments);
                result={content:[{type:'text',text:JSON.stringify(data)}]};
            } catch (e) { result={isError:true,content:[{type:'text',text:JSON.stringify(failure(e))}]}; }
        } else {
            output({...base,error:{code:-32601,message:'Method not found'}});
            continue;
        }
        output({...base,result});
    }
}
async function argsFor(name,parts) {
    if (parts[0]==='-') {
        let buffer='';
        process.stdin.setEncoding('utf8');
        for await (const chunk of process.stdin) buffer+=chunk;
        return JSON.parse(buffer.replace(/^\uFEFF/,''));
    }
    if (parts[0]?.startsWith('{')) return JSON.parse(parts[0]);
    const props=tools.find(t=>t.name===name)?.inputSchema.properties;
    if (!props) validate(name,{});
    const args=Object.create(null);
    if (parts.length && !parts[0].startsWith('--')) args[name==='search'?'q':'id']=parts.shift();
    for (let i=0;i<parts.length;i+=2) {
        const key=parts[i].slice(2);
        if (!parts[i].startsWith('--') || !Object.hasOwn(props,key)) {
            throw Object.assign(Error('Unexpected parameter'),{field:parts[i],expected:Object.keys(props).map(k=>'--'+k).join(', ')});
        }
        const value=parts[i+1];
        try {
            if (value===undefined) throw Error();
            args[key]=props[key].type==='string'?value:JSON.parse(value);
        } catch {
            throw Object.assign(Error('Invalid '+key),{field:key,expected:expected(props[key])});
        }
    }
    return args;
}
const argv=process.argv.slice(2);
let mapId=process.env.CAGE_MAP_ID||'default';
if (argv[0]==='--map') {argv.shift();mapId=argv.shift()||'';}
const [name,...parts]=argv;
try {
    if (!name || name==='help' || name==='--help') console.log(help(parts[0]).join('\n'));
    else if (name==='serve') await import('./server.mjs');
    else if (name==='mcp') await mcp();
    else output(await call(name,await argsFor(name,parts)));
} catch (e) {
    if (name==='serve') console.error(e);
    else output(failure(e));
    process.exitCode=1;
    if (name==='serve') process.exit(1);
}
