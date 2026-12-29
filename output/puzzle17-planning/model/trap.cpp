#include "corew.h"
int main(int c,char**v){Board b;int id,E;scanf("%d %d %d %d",&id,&b.W,&b.xw,&E);for(int i=0;i<E;i++){Edge e;scanf("%d %d %d %d",&e.ow,&e.op,&e.iw,&e.ip);b.e.push_back(e);}for(int i=0;i<b.W;i++)scanf("%d",&b.pair[i]);for(int i=0;i<b.W;i++)for(int j=0;j<4;j++)scanf("%d",&b.init[i][j]);b.build();
 Sim m(b);m.quarter=true;Graph g;g.explore(m,3000000);int dead=0;for(int d:g.dist)dead+=d<0;printf("L %d states %zu dead %d\n",g.L,g.st.size(),dead);Pot P(b);int NP=m.people(m.dec(g.st[0]));auto pot=[&](int s){return P.of(b,m.dec(g.st[s]))/2;};auto nm=[&](int a){string s;s+="ABCDE"[g.act[a]/2];s+=g.act[a]&1?'+':'-';return s;};
 int s=0;string pre;int turn=0;char*p=strdup(v[1]);for(char*t=strtok(p," ");t;t=strtok(0," ")){turn++;
  int safe=0,good=0,loss=0;for(int a=0;a<g.A;a++){int x=g.to[s*g.A+a];if(x==-1){loss++;continue;}if(x<0)continue;safe++;if(g.dist[x]>=0)good++;}
  printf("turn %d %s pot %d: %d loss, %d dead, %d alive\n",turn,t,pot(s),loss,safe-good,good);
  for(int a=0;a<g.A;a++){int x=g.to[s*g.A+a];if(x<0||g.dist[x]>=0)continue;vector<int>st={x},par={-1},mv={a};vector<char>seen(g.st.size());seen[x]=1;int best=0;auto val=[&](int k){return pot(k);};for(size_t k=0;k<st.size();k++){if(val(st[k])<val(st[best]))best=k;for(int z=0;z<g.A;z++){int y=g.to[st[k]*g.A+z];if(y>=0&&!seen[y]){seen[y]=1;st.push_back(y);par.push_back(k);mv.push_back(z);}}}
   string q;for(int k=best;k>=0;k=par[k])q=nm(mv[k])+" "+q;int e=st[best];string l;for(int z=0;z<g.A;z++)if(g.to[e*g.A+z]==-1)l+=nm(z)+",";printf("   TRAP %s basin %zu pot %d->%d rescued %d :: %s%s| losing next %s\n",nm(a).c_str(),st.size(),pot(x),pot(e),NP-m.people(m.dec(g.st[e])),pre.c_str(),q.c_str(),l.c_str());}
  int a=-1;for(int z=0;z<g.A;z++)if(nm(z)==t)a=z;if(a<0){puts("bad");return 1;}s=g.to[s*g.A+a];pre+=string(t)+" ";}
 printf("final dist %d\n",g.dist[s]);}
