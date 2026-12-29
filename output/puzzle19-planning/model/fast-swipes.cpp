// quarter-turn model plus fast swings of 180/270 degrees that carry every group past the mouths in between
#include "core9.h"
#include <map>
int main(){Board b;int id,E;scanf("%d %d %d %d",&id,&b.W,&b.xw,&E);for(int i=0;i<E;i++){Edge e;scanf("%d %d %d %d",&e.ow,&e.op,&e.iw,&e.ip);b.e.push_back(e);}for(int i=0;i<b.W;i++)scanf("%d",&b.pair[i]);for(int i=0;i<b.W;i++)for(int j=0;j<4;j++)scanf("%d",&b.init[i][j]);for(int i=0;i<E;i++){int n;scanf("%d",&n);b.route.push_back(vector<int>(n));}b.build();
 for(int byDrag=0;byDrag<2;byDrag++){Sim m(b);m.quarter=true;St s;m.start(s);map<u64,pair<int,pair<u64,string>>>best;vector<vector<u64>>lay(200);best[m.enc(s)]={0,{0,""}};lay[0].push_back(m.enc(s));bool done=false;
 for(int d=0;d<190&&!done;d++)for(size_t i=0;i<lay[d].size()&&!done;i++){u64 k=lay[d][i];if(best[k].first!=d)continue;St c=m.dec(k);if(!m.people(c)){string p;while(best[k].second.second.size()){p=best[k].second.second+" "+p;k=best[k].second.first;}printf("%s cost %d states %zu: %s\n",byDrag?"drags":"quarter-turns",d,best.size(),p.c_str());done=true;break;}
  for(int a:m.actions())for(int n=1;n<=3;n++){St t=c;int w=a/2,D=a&1?1:-1;for(int z=0;z<n;z++){m.rot(t,w,D);if(b.pair[w]>=0)m.rot(t,b.pair[w],-D);}if(!m.settle(t))continue;u64 e=m.enc(t);int nd=d+(byDrag?1:n);auto it=best.find(e);if(it==best.end()||it->second.first>nd){string q;q+="ABCDE"[w];q+=a&1?'+':'-';q+=char('0'+n);best[e]={nd,{k,q}};lay[nd].push_back(e);}}}
 if(!done)puts("none");}}
