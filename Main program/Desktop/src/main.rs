#![windows_subsystem = "windows"]
use std::{
    env, fs, error::Error, io::{BufRead, BufReader}, path::{Path, PathBuf},
    os::windows::{io::AsRawHandle, process::CommandExt}, process::{Child, Command, Stdio},
    ptr::{null,null_mut}, time::{Duration,Instant}, thread, sync::{Arc,atomic::{AtomicU16,Ordering}},
};
use tao::{
    event::{Event,WindowEvent}, event_loop::{ControlFlow,EventLoopBuilder},
    window::{Icon,WindowBuilder}, dpi::{LogicalSize,PhysicalSize},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle,GetLastError,ERROR_ALREADY_EXISTS,HANDLE},
    System::{JobObjects::*,Threading::CreateMutexW}, UI::WindowsAndMessaging::*,
};
use wry::{WebContext,WebViewBuilder,WebViewBuilderExtWindows,NewWindowResponse};
const INSTALLED:bool=cfg!(feature="installed");
fn wide(value:&str)->Vec<u16> {value.encode_utf16().chain(Some(0)).collect()}
fn alert(value:&str) {
    unsafe {MessageBoxW(null_mut(),wide(value).as_ptr(),wide("CAgE Map").as_ptr(),MB_OK|MB_ICONERROR);}
}

struct Handle(HANDLE);
impl Drop for Handle {fn drop(&mut self) {unsafe {CloseHandle(self.0);}}}
fn single_instance(library:&str,title:&str)->Result<Option<Handle>,Box<dyn Error>> {
    unsafe {
        let handle=CreateMutexW(null(),0,wide(&format!(r"Local\CAgE.Map.{library}")).as_ptr());
        if handle.is_null() {return Err(std::io::Error::last_os_error().into());}
        let already=GetLastError()==ERROR_ALREADY_EXISTS;
        let mutex=Handle(handle);
        if already {
            let win=FindWindowW(null(),wide(title).as_ptr());
            if !win.is_null() {
                if IsIconic(win)!=0 {ShowWindow(win,SW_RESTORE);}
                SetForegroundWindow(win);
            }
            return Ok(None);
        }
        Ok(Some(mutex))
    }
}
// Hold a job for this child only. Closing the pipe normally lets Node drain requests.
// The job limits the lifetime even if the GUI is forcibly ended during startup.
struct Service { child: Child, _job: Option<Handle> }
impl Service {
    fn start(program:&Path,runtime:&Path,library:&str)->Result<Self,Box<dyn Error>> {
        let log=fs::File::create(runtime.join("service.log"))?;
        let node=if INSTALLED {
            let bundled=program.join("node.exe");
            if bundled.is_file() {bundled} else {
                let path=PathBuf::from(fs::read_to_string(program.join("node.path"))?.trim());
                if !path.is_absolute()||!path.is_file(){return Err("Node.js moved. Run CAgE Map Setup again to choose another runtime.".into());}
                path
            }
        } else {
            let local=program.join("../Dependencies/node.path");
            if local.is_file(){PathBuf::from(fs::read_to_string(local)?.trim())}
            else {PathBuf::from("node.exe")}
        };
        let child=Command::new(node).current_dir(program.join("Web"))
            .args(["--optimize-for-size","--max-semi-space-size=4","kg.mjs","serve"]).env("CARNOT_LIBRARY",library).env("CAGE_DESKTOP","1")
            .env("NODE_DISABLE_COMPILE_CACHE","1").env_remove("NODE_OPTIONS")
            .creation_flags(0x08000000).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(log).spawn()?;
        let mut service=Self{child,_job:None};
        unsafe {
            let job=CreateJobObjectW(null(),null());
            if !job.is_null() {
                let owner=Handle(job);
                let mut info:JOBOBJECT_EXTENDED_LIMIT_INFORMATION=std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                if SetInformationJobObject(job,JobObjectExtendedLimitInformation,std::ptr::from_ref(&info).cast(),
                    std::mem::size_of_val(&info) as u32)!=0 && AssignProcessToJobObject(job,service.child.as_raw_handle())!=0 {
                    service._job=Some(owner);
                }
            }
        }
        Ok(service)
    }
}
impl Drop for Service {
    fn drop(&mut self) {
        self.child.stdin.take();
        let until=Instant::now()+Duration::from_secs(5);
        while let Ok(None)=self.child.try_wait() {
            if Instant::now()>=until {let _=self.child.kill();break;}
            thread::sleep(Duration::from_millis(35));
        }
        let _=self.child.wait();
    }
}
enum Signal { Ready(String),Stopped,Close(bool),Export(bool),Folder }
fn map_folder(owner:isize)->Option<String> {
    use windows::Win32::{Foundation::HWND,System::Com::{CoCreateInstance,CoTaskMemFree,CLSCTX_INPROC_SERVER},
        UI::Shell::{FileOpenDialog,IFileOpenDialog,FOS_PICKFOLDERS,FOS_FORCEFILESYSTEM,FOS_PATHMUSTEXIST,
            FOS_DONTADDTORECENT,FOS_NOCHANGEDIR,SIGDN_FILESYSPATH}};
    unsafe {
        let dialog:IFileOpenDialog=CoCreateInstance(&FileOpenDialog,None,CLSCTX_INPROC_SERVER).ok()?;
        dialog.SetOptions(FOS_PICKFOLDERS|FOS_FORCEFILESYSTEM|FOS_PATHMUSTEXIST|FOS_DONTADDTORECENT|FOS_NOCHANGEDIR).ok()?;
        dialog.Show(Some(HWND(owner as _))).ok()?;
        let path=dialog.GetResult().ok()?.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
        let name=path.to_string().ok();
        CoTaskMemFree(Some(path.0.cast()));
        name
    }
}
fn save_path(dir:&Path,path:&mut PathBuf)->bool {
    let Some(raw)=path.file_name().and_then(|n|n.to_str()) else {return false;};
    let name=raw.replace(['<','>',':','"','/','\\','|','?','*'],"_");
    let Some((stem,ext))=name.rsplit_once('.') else {return false;};
    if !matches!(ext,"md"|"png"|"svg"|"json") {return false;}
    for i in 0..10000 {
        let file=if i==0 {name.clone()} else {format!("{stem} ({i}).{ext}")};
        let dest=dir.join(file);
        if !dest.exists() {*path=dest;return true;}
    }
    false
}
fn run()->Result<(),Box<dyn Error>> {
    let base=env::current_exe()?.parent().ok_or("Application directory missing")?.to_owned();
    let root=if INSTALLED {base.as_path()} else {base.parent().ok_or("Project directory missing")?};
    let program=if INSTALLED {root.join("App")} else {base.clone()};
    let arg=env::args().nth(1).unwrap_or_else(||"--review".into());
    let library=if INSTALLED {"personal"} else {arg.trim_start_matches("--")};
    let test=library.strip_prefix("test-sample-").is_some_and(|s|!s.is_empty()&&s.bytes().all(|b|b.is_ascii_digit()));
    if !test&&!matches!(library,"review"|"personal"){return Err("Choose --review or --personal.".into());}
    let title=if INSTALLED {"CAgE Map · Library".to_string()} else {match library {"review"=>"CAgE Map".to_string(),"personal"=>"CAgE Map · Personal".to_string(),_=>format!("CAgE Map · {library}")}};
    let Some(_mutex)=single_instance(if INSTALLED {"Installed"} else {library},&title)? else {return Ok(());};
    let data=root.join(if test {"Test Scripts"} else {"Libraries"}).join(library);
    let runtime=if INSTALLED {root.join("Runtime/Desktop")} else if test {data.join("Desktop")} else {root.join("Dependencies/Runtime").join(format!("Desktop-{library}"))};
    let profile=runtime.join("WebView");
    let exports=data.join("Exports");
    fs::create_dir_all(&exports)?;
    fs::create_dir_all(&profile)?;
    for key in ["TEMP","TMP","HOME","USERPROFILE","LOCALAPPDATA","APPDATA"] {env::set_var(key,&runtime);}
    env::set_var("WEBVIEW2_USER_DATA_FOLDER",&profile);
    env::set_current_dir(&runtime)?;
    let mut service=Service::start(&program,&runtime,library)?;
    let stdout=service.child.stdout.take().ok_or("Startup pipe unavailable")?;
    let events=EventLoopBuilder::<Signal>::with_user_event().build();
    let proxy=events.create_proxy();
    thread::spawn(move||{
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(url)=line.strip_prefix("CAGE_READY ") {
                let _=proxy.send_event(Signal::Ready(url.into()));
            }
        }
        let _=proxy.send_event(Signal::Stopped);
    });
    let icon=if INSTALLED {program.join("M42-knowledge-graph.ico")} else {root.join("M42-knowledge-graph.ico")};
    let updates=program.join("Update.exe");
    let mut builder=WindowBuilder::new().with_title(&title)
        .with_window_icon(Some(Icon::from_path(&icon,Some(PhysicalSize::new(32,32)))?))
        .with_taskbar_icon(Some(Icon::from_path(&icon,Some(PhysicalSize::new(64,64)))?))
        .with_inner_size(LogicalSize::new(1340.0,860.0))
        .with_min_inner_size(LogicalSize::new(780.0,540.0));
    if let Some(monitor)=events.primary_monitor() {
        let size=monitor.size().to_logical::<f64>(monitor.scale_factor());
        builder=builder.with_inner_size(LogicalSize::new((size.width*0.91).min(1440.0),(size.height*0.84).min(900.0)));
    }
    let window=builder.build(&events)?;
    let port=Arc::new(AtomicU16::new(0));
    let active=port.clone();
    let reported=events.create_proxy();
    let choose=events.create_proxy();
    let mut context=WebContext::new(Some(profile));
    let view=WebViewBuilder::new_with_web_context(&mut context)
        .with_browser_extensions_enabled(false).with_devtools(false)
        .with_additional_browser_args("--disable-background-networking --disable-component-update --disable-sync --disable-breakpad --disable-crash-reporter --no-proxy-server --disable-features=msEdgeSidebarV2,msWebOOUI")
        .with_html(include_str!("../startup.html"))
        .with_initialization_script(if INSTALLED {concat!("window.cageDesktop=true;window.cageRelease='",env!("CARGO_PKG_VERSION"),"';")} else {"window.cageDesktop=true;"})
        .with_ipc_handler(move |msg|{
            if msg.body()=="choose-map-folder" {let _=choose.send_event(Signal::Folder);}
            if INSTALLED&&msg.body()=="check-update"&&Command::new(&updates).spawn().is_err() {
                alert("Could not start the update checker. Run Setup again to repair this installation.");
            }
        })
        .with_navigation_handler(move |url|{
            let p=active.load(Ordering::Acquire);
            if p==0 {url=="about:blank"} else {url.starts_with(&format!("http://127.0.0.1:{p}/"))}
        })
        .with_new_window_req_handler(|_,_|NewWindowResponse::Deny)
        .with_download_started_handler(move |url,path|url.starts_with("blob:http://127.0.0.1:")&&save_path(&exports,path))
        .with_download_completed_handler(move |_,_,ok|{let _=reported.send_event(Signal::Export(ok));})
        .build(&window)?;
    let proxy=events.create_proxy();
    let mut live=Some((service,view,_mutex));
    let mut confirming=false;
    events.run(move |event,_,flow|{
        *flow=ControlFlow::Wait;
        let Some((_,view,_))=live.as_ref() else {*flow=ControlFlow::Exit;return;};
        let mut quit=false;
        match event {
            Event::UserEvent(Signal::Ready(url))=>{
                let p=url.strip_prefix("http://127.0.0.1:").and_then(|s|s.split_once("/#access="))
                    .and_then(|(p,k)|if k.len()==64&&k.bytes().all(|b|b.is_ascii_hexdigit()){p.parse::<u16>().ok()}else{None});
                if let Some(p)=p {
                    port.store(p,Ordering::Release);
                    if view.load_url(&url).is_err() {alert("Cannot open the local workspace.");quit=true;}
                } else {quit=true;}
            }
            Event::UserEvent(Signal::Export(ok))=>{
                let _=view.evaluate_script(&format!("window.dispatchEvent(new CustomEvent('cage-export',{{detail:{ok}}}));"));
            }
            Event::UserEvent(Signal::Folder)=>{
                let name=map_folder(window.hwnd() as isize).unwrap_or_default();
                let js:String=name.encode_utf16().map(|v|format!("\\u{v:04x}")).collect();
                let _=view.evaluate_script(&format!("window.dispatchEvent(new CustomEvent('cage-folder',{{detail:'{js}'}}))"));
            }
            Event::UserEvent(Signal::Stopped)=>{
                alert("The library service stopped. Close any running web server for this library and try again. See service.log in the project runtime directory.");
                quit=true;
            }
            Event::UserEvent(Signal::Close(allow))=>{confirming=false;quit=allow;}
            Event::WindowEvent{event:WindowEvent::CloseRequested,..} if !confirming=>{
                let reply=proxy.clone();
                confirming=true;
                quit=port.load(Ordering::Acquire)==0||view.evaluate_script_with_callback(
                    "window.cageCanClose ? window.cageCanClose() : true",
                    move |value|{let _=reply.send_event(Signal::Close(value!="false"));}).is_err();
            }
            Event::LoopDestroyed|Event::WindowEvent{event:WindowEvent::Destroyed,..}=>quit=true,
            _=>()
        }
        if quit {
            window.set_visible(false);
            if let Some((service,view,mutex))=live.take() {drop(view);drop(service);drop(mutex);}
            *flow=ControlFlow::Exit;
        }
    })
}
fn main(){if let Err(e)=run(){alert(&format!("Could not start CAgE Map.\n\n{e}"));}}
