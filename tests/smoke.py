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
    cli('启动','测试','--已获许可')
    q=message()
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
