from pathlib import Path
import os,runpy,sys
if sys.argv[1:2] not in (['状态'],['结果'],['启动'],['停止']):
    raise SystemExit('支持：状态、结果、启动、停止')
base = Path(os.environ.get('DOUYIN_LEADS_HOME',Path(__file__).resolve().parents[3]))
target = base/'agent.py'
if not target.is_file() or target.resolve()==Path(__file__).resolve():
    raise SystemExit('请设置 DOUYIN_LEADS_HOME 指向项目根目录')
runpy.run_path(str(target),run_name='__main__')
