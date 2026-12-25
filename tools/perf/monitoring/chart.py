"""Render the saved Grafana datasource measurements to an offline HTML chart (requires plotly)."""
import json
import sys
from datetime import datetime
from pathlib import Path

import plotly.graph_objects as go
from plotly.subplots import make_subplots

archive = Path(__file__).resolve().parents[3] / 'docs/lte/performance/remote'
figure = make_subplots(rows=2,cols=2,vertical_spacing=.19,horizontal_spacing=.12,
                       subplot_titles=['API PostgreSQL pool','PostgreSQL active sessions by wait',
                                       'Redis and API CPU use','Completed and dropped operations'])
choices = []
for run_id in sys.argv[2:]:
    folder = archive / run_id
    report = json.loads((folder/'report.json').read_text())
    series = json.loads((folder/'grafana-series.json').read_text())['phases']
    intervals = list(map(json.loads,(folder/'requests-timeseries.jsonl').read_text().splitlines()))
    for index,p in enumerate(report['phases']):
        start = datetime.fromisoformat(p['startedAt']).timestamp()
        caption = f'{report["options"]["scenario"]} · {p["rate"]}/s · {"passed" if p["passed"] else "failed"}'
        first = len(figure.data)
        curves = [('pool_used','Connections used',1,1),('pool_waiting','Requests waiting',1,1),
                  ('pg_wal_waits','WAL write / sync',1,2),('pg_row_waits','Transaction / tuple',1,2),
                  ('redis_cpu_cores','Redis CPU',2,1),('api_cpu_cores','API CPU',2,1)]
        for name,label,row,col in curves:
            pts = series[str(p['rate'])][name]
            figure.add_trace(go.Scatter(name=label,x=[t-start for t,v in pts],y=[float(v) for t,v in pts],
                                        mode='lines',line_shape='hv',visible=False),row,col)
        seconds = [s for s in intervals if s['phase']==index and s['intervalSeconds']>0]
        for key in ['completed','dropped']:
            figure.add_trace(go.Scatter(name=key.capitalize(),
                             x=[datetime.fromisoformat(s['timestamp']).timestamp()-start for s in seconds],
                             y=[s[key]/s['intervalSeconds'] for s in seconds],mode='lines',visible=False),2,2)
        choices.append((caption,first,len(figure.data)))
buttons = []
for caption,first,end in choices:
    visible = [first<=i<end for i in range(len(figure.data))]
    buttons.append(dict(label=caption,method='update',args=[{'visible':visible}]))
initial = next((i for i,(caption,_,_) in enumerate(choices) if caption.startswith('lte-mixed · 450/')),0)
for i in range(choices[initial][1],choices[initial][2]):figure.data[i].visible=True
for row,col,label in [(1,1,'Count'),(1,2,'Sessions'),(2,1,'CPU cores'),(2,2,'Operations/s')]:
    figure.update_yaxes(title_text=label,rangemode='tozero',row=row,col=col)
    figure.update_xaxes(title_text='Seconds into stage',row=row,col=col)
figure.update_layout(template='plotly_white',height=800,margin=dict(t=145,b=80),hovermode='x unified',
                     title='LTE performance · Grafana measurements',legend=dict(orientation='h',y=-.16),
                     updatemenus=[dict(buttons=buttons,active=initial,x=0,y=1.18,xanchor='left')])
figure.write_html(sys.argv[1],include_plotlyjs=True,config={'displaylogo':False,'responsive':True})
