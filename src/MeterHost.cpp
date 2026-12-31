// Local stdio resource provider. One small broker per MCP connection; one shared UI per desktop.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <winrt/base.h>
#include <winrt/Windows.Data.Json.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <array>
#include <string>
#include <string_view>

using namespace winrt;
using namespace Windows::Data::Json;
using namespace std::literals;
namespace {
constexpr wchar_t mutexName[]=L"Local\\CodexMeterBar_Inline_1";
constexpr auto statusUri=L"meter://local/status"sv;
bool live() noexcept {
    HANDLE value=OpenMutexW(SYNCHRONIZE,FALSE,mutexName);
    if(!value)return false;
    CloseHandle(value);
    return true;
}
BOOL CALLBACK checkWindow(HWND window,LPARAM param) {
    wchar_t cls[64]={}; DWORD pid=0;
    if(!GetClassNameW(window,cls,64)||wcscmp(cls,L"Chrome_WidgetWin_1")!=0)return TRUE;
    GetWindowThreadProcessId(window,&pid);
    HANDLE app=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,pid);
    if(!app)return TRUE;
    std::array<wchar_t,1024> path{}; DWORD len=static_cast<DWORD>(path.size());
    const bool match=QueryFullProcessImageNameW(app,0,path.data(),&len)&&
      wcsstr(path.data(),L"\\WindowsApps\\OpenAI.Codex_")&&
      std::wstring_view(path.data(),len).ends_with(L"__2p2nqsd0c76g0\\app\\ChatGPT.exe");
    CloseHandle(app);
    if(match){*reinterpret_cast<bool*>(param)=true;return FALSE;}
    return TRUE;
}
void attach() {
    if(live())return;
    // Several local sessions can finish MCP initialization at the same time.
    // Hold a separate gate until the shared UI has acquired its own mutex.
    HANDLE gate=CreateMutexW(nullptr,FALSE,L"Local\\CodexMeterBar_Inline_1_Launch");
    const auto status=GetLastError();
    if(!gate)return;
    winrt::handle busy{gate};
    if(status==ERROR_ALREADY_EXISTS||live())return;
    bool found=false;
    for(int attempt=0;attempt<12;++attempt){
        if(attempt)Sleep(170);
        if(live())return;
        EnumWindows(checkWindow,reinterpret_cast<LPARAM>(&found));
        if(found)break;
    }
    if(!found||live())return;
    wchar_t own[32768];DWORD size=GetModuleFileNameW(nullptr,own,32768);
    if(size==0||size>=32768)return;
    const std::wstring path(own,size);
    const auto folder=path.substr(0,path.rfind(L'\\'));
    const auto exe=folder+L"\\CodexMeterBar.exe";
    std::wstring command=L"\""+exe+L"\" --attach";
    STARTUPINFOW si{};si.cb=sizeof(si);si.dwFlags=STARTF_USESHOWWINDOW;si.wShowWindow=SW_HIDE;
    PROCESS_INFORMATION pi{};
    if(CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW,nullptr,folder.c_str(),&si,&pi)){
        CloseHandle(pi.hThread);
        winrt::handle running{pi.hProcess};
        for(int i=0;i<100&&!live();i++){
            if(WaitForSingleObject(running.get(),35)!=WAIT_TIMEOUT)break;
        }
    }
}
void CALLBACK onReady(PTP_CALLBACK_INSTANCE instance,void*) noexcept {
    // The desktop may retire the MCP session that launched the shared UI.
    // Other open sessions can take over without installing any background service.
    // An intentional --stop wakes all connected sessions and disables recovery.
    CallbackMayRunLong(instance);
    try{
        int misses=0;
        for(;;){
            if(!live())attach();
            winrt::handle stop;
            for(int i=0;i<24;++i){
                stop.attach(OpenEventW(SYNCHRONIZE,FALSE,L"Local\\CodexMeterBar_Inline_1_stop"));
                if(stop)break;
                Sleep(40);
            }
            if(!stop){
                if(++misses<2)continue;
                return;
            }
            misses=0;
            for(;;){
                DWORD state=WaitForSingleObject(stop.get(),650);
                if(state!=WAIT_TIMEOUT)return;
                if(!live())break;
            }
        }
    }catch(...){}
}
bool writeLine(const std::string& line) {
    size_t sent=0;
    while(sent<line.size()){
        DWORD n=0;
        if(!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),line.data()+sent,static_cast<DWORD>(line.size()-sent),&n,nullptr)||!n)return false;
        sent+=n;
    }
    return true;
}
bool processMessage(std::string_view line,bool& started) {
    if(line.starts_with("\xEF\xBB\xBF"sv))line.remove_prefix(3);
    JsonObject m{nullptr};
    if(!JsonObject::TryParse(to_hstring(line),m))return true;
    auto method=m.GetNamedString(L"method",L"");
    if(method==L"notifications/initialized"){
        if(!started){started=true;if(!TrySubmitThreadpoolCallback(onReady,nullptr,nullptr))attach();}
        return true;
    }
    if(!m.HasKey(L"id"))return true;
    auto id=m.GetNamedValue(L"id");
    if(id.ValueType()!=JsonValueType::String&&id.ValueType()!=JsonValueType::Number&&id.ValueType()!=JsonValueType::Null)return true;
    const std::string prefix=R"({"jsonrpc":"2.0","id":)"+to_string(id.Stringify())+",";
    auto args=m.GetNamedObject(L"params",nullptr);
    std::string body;
    if(method==L"initialize"){
        auto v=args?args.GetNamedString(L"protocolVersion",L""):hstring{};
        if(v!=L"2024-11-05"&&v!=L"2025-03-26"&&v!=L"2025-06-18"&&v!=L"2025-11-25") v=L"2025-11-25";
        body=R"({"protocolVersion":")"+to_string(v)+R"(","capabilities":{"resources":{"listChanged":false},"tools":{"listChanged":false}},"serverInfo":{"name":"codex-meter","version":"1.3.0"}})";
    } else if(method==L"ping")body="{}";
    else if(method==L"tools/list")body=R"({"tools":[]})";
    else if(method==L"resources/templates/list")body=R"({"resourceTemplates":[]})";
    else if(method==L"resources/list")body=R"({"resources":[{"uri":"meter://local/status","name":"Codex 用量条状态","description":"仅返回本地面板是否运行。","mimeType":"application/json"}]})";
    else if(method==L"resources/read"&&args&&args.GetNamedString(L"uri",L"")==statusUri){
        body=R"({"contents":[{"uri":"meter://local/status","mimeType":"application/json","text":"{\"running\":)"+std::string(live()?"true":"false")+R"(}"}]})";
    }else return writeLine(prefix+R"("error":{"code":-32601,"message":"Unsupported method"}})"+"\n");
    return writeLine(prefix+"\"result\":"+body+"}\n");
}
}
int APIENTRY wWinMain(HINSTANCE,HINSTANCE,PWSTR,int) {
    try{
        init_apartment(apartment_type::multi_threaded);
        std::array<char,4096> buf{};std::string pending;
        bool skip=false,started=false;
        DWORD count=0;
        while(ReadFile(GetStdHandle(STD_INPUT_HANDLE),buf.data(),static_cast<DWORD>(buf.size()),&count,nullptr)&&count){
            for(DWORD i=0;i<count;i++){
                if(buf[i]=='\n'){
                    if(!skip&&!pending.empty()){
                        try {if(!processMessage(pending,started))return 0;}catch(const hresult_error&){}
                    }
                    skip=false;pending.clear();
                }else if(!skip&&buf[i]!='\r'){
                    if(pending.size()>=524288){skip=true;pending.clear();}else pending.push_back(buf[i]);
                }
            }
        }
        return 0;
    } catch(...){return 1;}
}
