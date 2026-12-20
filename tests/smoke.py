"""Synthetic native messaging integration test. No browser or real account."""
import base64, csv, hashlib, json, os, struct, subprocess, sys, tempfile
from pathlib import Path

base = Path(__file__).resolve().parents[1]
manifest = json.loads((base/'extension/manifest.json').read_text('utf-8-sig'))
digest = hashlib.sha256(base64.b64decode(manifest['key'])).hexdigest()
ext = ''.join(chr(97+int(x,16)) for x in digest[:32])
assert 'chrome-extension://'+ext+'/' in (base/'agent.py').read_text('utf8')
version = manifest['version']
assert version in (base/'extension/worker.js').read_text('utf-8-sig')
with tempfile.TemporaryDirectory() as folder:
    env = dict(os.environ, LOCALAPPDATA=folder, DOUYIN_LEADS_HOME=str(base))
    py = [sys.executable,'-B','-X','utf8']
    def cli(*args, fail=False):
        r = subprocess.run(py+[str(base/'skills/douyin-leads/scripts/agent.py'),*args],
                           env=env,capture_output=True,timeout=10)
        assert bool(r.returncode)==fail, r.stderr
        return r.stdout.decode()
    def message(**payload):
        msg = dict(version=version,engine='ai-agent')
        msg.update(payload)
        data = json.dumps(msg).encode()
        buf = subprocess.check_output(py+[str(base/'agent.py'),'host'], env=env,
              input=struct.pack('<I',len(data))+data,timeout=10)
        assert struct.unpack('<I',buf[:4])[0]==len(buf)-4
        return json.loads(buf[4:])
    assert not json.loads(cli('状态'))['在线']
    message(version='0.0.0')
    cli('启动','测试','--已获许可',fail=True)
    message()
    cli('启动','测试',fail=True)
    for flag in ['--视频天数','--评论天数']:
        for bad in ['0','366','1.5']:
            cli('启动','测试','--已获许可',flag,bad,fail=True)
    cli('启动','测试','--已获许可','--有效视频数量','0',fail=True)
    cli('启动','测试','--已获许可','--有效视频数量','31',fail=True)
    cli('启动','测试','--已获许可','--有效视频数量','4','--视频天数','365','--评论天数','1')
    q=message()
    assert q['num']==4
    assert (q['videoDays'],q['commentDays'])==(365,1)
    assert q['kw']=='测试'
    cli('启动','其他','--已获许可',fail=True)
    rows=[['https://example.org','样例','匿名','=1+1']]*2
    message(id=q['id'],done=True,rows=rows,read=2,status='完成 测试')
    assert json.loads(cli('结果'))==rows
    assert json.loads(cli('结果','--起始','2','--条数','1'))==rows[1:]
    path=Path(folder)/'test.csv'
    cli('结果','--导出',str(path))
    with path.open(encoding='utf-8-sig') as f:
        assert list(csv.reader(f))[1][-1]=="'=1+1"
    cli('结果','--导出',str(path),fail=True)
    cli('启动','停止演示','--已获许可')
    cli('停止')
    assert message()['stop']
print('PASS',version)

import runpy
with tempfile.TemporaryDirectory() as folder:
    os.environ['LOCALAPPDATA']=folder
    app=runpy.run_path(str(base/'agent.py'))
    assert app['WORKER_VERSION']==version
    view=app['body_view']
    for raw,expected in [('...\n案例询价\n5月前·示例\n0\n回复\n乙\n其他','案例询价'),
                         ('甲\n作者\n...\n答复\n昨天·示例','答复'),
                         ('...\n作者赞过\n1月前·示例',''),
                         ('第一行\n第二行','第一行\n第二行'),('0','0')]:
        record=['','','甲',raw]
        assert view(record)[3]==expected and record[3]==raw
print('PASS body view',app['APP_VERSION'])
with tempfile.TemporaryDirectory() as folder:
    os.environ['LOCALAPPDATA']=folder
    app=runpy.run_path(str(base/'agent.py'))
    day=app['dt'].date(2026,12,21)
    data=[['url','标题','甲','项目预算','6天前','A'],['url','标题','乙','问价','1月前','B'],['url','标题','甲','其他','昨天','C']]
    assert [x[0] for x in app['review'](data,day)]==[3,1]
    for t in ['7天前','1月前','168小时前','12-14','']:
        assert not app['review']([['url','t','n','x',t,'D']],day)
    assert app['review'](data,day)[-1][-2]=='近7天'
    assert len(app['review'](data,day,365))==3
    assert not app['review'](data,day,1)
    assert len(app['review'](data,day,30))==2
    app['remember'](data[:1])
    assert app['review'](data[:1],day)[0][-1]=='历史同文'
    app['write']('customers',{app['keys'](data[0])[1]:1})
    assert app['review'](data,day)[-1][-1]=='历史客户'
    assert app['review'](data,day)[0][-1]=='新记录'
    assert app['age']('11-20',day)==31
print('PASS history and time')
