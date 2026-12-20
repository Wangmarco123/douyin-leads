import argparse
import csv
import re
import json
import os
import struct
import sys
import time
import uuid
from pathlib import Path

APP_VERSION = '2.2.4'
WORKER_VERSION = '2.2.3'
HEARTBEAT_TIMEOUT = 10
base = Path(__file__).resolve().parent
root = Path(os.environ['LOCALAPPDATA']) / 'DouyinAuthorizedAgent2'
root.mkdir(exist_ok=True)


def read(k):
    try:
        return json.loads((root / k).read_text('utf8'))
    except FileNotFoundError:
        return {}


def write(k, data):
    tmp = root / uuid.uuid4().hex
    tmp.write_text(json.dumps(data, ensure_ascii=False), 'utf8')
    for _ in range(30):
        try:
            os.replace(tmp, root / k)
            return
        except PermissionError:
            time.sleep(.05)
    raise RuntimeError('状态文件被占用')


def host():
    while True:
        b = sys.stdin.buffer.read(4)
        if not b:
            return
        n = struct.unpack('<I', b)[0]
        if n > 5000000:
            return
        msg = json.loads(sys.stdin.buffer.read(n))
        q = read('job')
        if msg.get('engine'):
            write('worker', {'engine': msg.get('engine'), 'version': str(msg.get('version', '')), 'seen': time.time()})
        if msg.get('id') and msg['id'] == q.get('id'):
            if msg.get('status') == '连接中断，已停止':
                msg = dict(read('state'), **msg)
            write('state', msg)
            if msg.get('done'):
                write('finished', {'id': msg['id']})
        write('heartbeat', {'time': time.time()})
        if q.get('id') and q.get('id') == read('state').get('id'):
            q['started'] = True
        compatible = msg.get('engine') == 'ai-agent' and msg.get('version') == WORKER_VERSION
        out = json.dumps(q if compatible and q.get('id') != read('finished').get('id') else {}).encode()
        sys.stdout.buffer.write(struct.pack('<I', len(out)) + out)
        sys.stdout.buffer.flush()


def install():
    import winreg
    name = 'cn.local.dy_assistant_v2'
    key = r'Software\Google\Chrome\NativeMessagingHosts' + '\\' + name
    if sys.argv[1] == '卸载':
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key)
        return
    bat = root / 'host.cmd'
    bat.write_text('@echo off\r\nchcp 65001 >nul\r\n"' + sys.executable + '" -B -X utf8 "' + str(base / 'agent.py') + '" host\r\n', 'utf8')
    path = root / 'host.json'
    path.write_text(json.dumps(dict(name=name, description='Local lead agent', path=str(bat), type='stdio', allowed_origins=['chrome-extension://dbhgdehignjpjcahlejlbbieemibjlhj/'])), 'utf8')
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as h:
        winreg.SetValueEx(h, '', 0, winreg.REG_SZ, str(path))
    print('本机通信已注册，请加载插件并点击图标启用。')


def runtime_info():
    now = time.time()
    online = now - read('heartbeat').get('time', 0) < HEARTBEAT_TIMEOUT
    w = read('worker') if online else {}
    ready = online and w.get('version') == WORKER_VERSION and w.get('engine') == 'ai-agent' and now - w.get('seen', 0) < HEARTBEAT_TIMEOUT
    return online, ready, w


def csv_safe(value):
    s = str(value)
    if s.lstrip(' \t\r\n').startswith(('=', '+', '-', '@')) or s[:1] in ('\t', '\r'):
        return "'" + s
    return s


def body_view(row):
    """Return a derived display view, never overwrite captured data."""
    url,title,nick,raw = row[:4]
    lines = raw.splitlines()
    alias = nick.splitlines()[0] if nick else ''
    if lines[:1] == [alias] and alias:
        lines.pop(0)
    if lines[:2] == ['作者','...']:
        lines.pop(0)
    if lines[:1] == ['...'] and len(lines)>1:
        lines.pop(0)
    stamp = re.compile(r'^(?:刚刚|昨天|今天|前天|\d+\s*(?:秒|分钟|小时|天|周|个月|月|年)前|(?:\d{4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?)(?:\s+\d{1,2}:\d{2})?\s*[·•・]\s*[^·•・\n]{1,24}$')
    for i,line in enumerate(lines):
        if stamp.fullmatch(line.strip()):
            lines=lines[:i]
            if lines[-1:] == ['作者赞过']:
                lines.pop()
            break
    return [url,title,alias,'\n'.join(lines).strip()]


def main():
    sys.stdout.reconfigure(encoding='utf8')
    if sys.argv[1:2] == ['host']:
        return host()
    if sys.argv[1:2] in (['安装'], ['卸载']):
        return install()
    p = argparse.ArgumentParser()
    p.add_argument('动作', choices=['启动', '停止', '状态', '结果'])
    p.add_argument('词', nargs='?')
    p.add_argument('--已获许可', action='store_true')
    p.add_argument('--数量', type=int, default=10, choices=range(1, 31))
    p.add_argument('--导出', type=Path)
    p.add_argument('--起始',type=int,default=1)
    p.add_argument('--条数',type=int)
    p.add_argument('--正文', action='store_true', help='派生正文视图，保留原始记录')
    a = p.parse_args()
    if a.正文 and (a.动作!='结果' or a.导出):
        p.error('--正文仅用于结果查看，导出请使用原始记录')
    if a.起始<1 or (a.条数 is not None and a.条数<1):p.error('起始和条数必须为正整数')
    q = read('job')
    s = read('state')
    active = bool(q) and q['id'] != read('finished').get('id')
    online, ready, w = runtime_info()
    if a.动作 == '启动':
        keyword = (a.词 or '').strip()
        if not a.已获许可 or not keyword:
            p.error('请指定关键词并确认已获网页自动检索和评论处理许可')
        if not online:
            p.error('插件未连接，请先启用本机通信')
        if active:
            p.error('已有任务，请先停止')
        if not ready:
            p.error('后台插件内核未就绪：需要 2.2.3 AI 智能体接管版，请核查扩展和本机通信是否已重新加载')
        write('job', dict(id=uuid.uuid4().hex, kw=keyword, num=a.数量))
        print('已提交')
        return
    if a.动作 == '停止':
        if active:
            write('job', dict(q, stop=True))
        print('已请求停止' if active else '没有运行任务')
        return
    if s.get('id') != q.get('id'):
        s = {}
    rows = s.pop('rows', [])
    if a.动作 == '结果' and a.导出:
        with a.导出.open('x', newline='', encoding='utf-8-sig') as f:
            csv_writer = csv.writer(f)
            csv_writer.writerow(['视频链接', '标题', '昵称', '原评论'])
            for r in rows:
                csv_writer.writerow([csv_safe(v) for v in r[:4]])
    if a.动作 == '结果':
        batch=rows[a.起始-1:][:a.条数]
        print(json.dumps([body_view(r) for r in batch] if a.正文 else batch, ensure_ascii=False))
    else:
        print(json.dumps(dict(在线=online, 引擎='AI智能体' if ready else '未确认', 版本=w.get('version', '') if ready else '', 条数=len(rows), 状态=s.get('status', '排队中' if active else '空闲'), 已读=s.get('read', 0), 完成=s.get('done', False), 截断=bool(s.get('truncated', False)), 缺标题=bool(s.get('missingTitle')), 阶段=s.get('phase',''), 已查视频=s.get('videos',0), 部分不可读=bool(s.get('partial')), 逐视频条数=s.get('perVideo',[]), 程序版本=APP_VERSION), ensure_ascii=False))


if __name__ == '__main__':
    main()
