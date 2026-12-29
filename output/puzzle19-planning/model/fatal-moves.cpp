// full reachable graph with sealed 45-degree stops; E<=6 so 7^6*2^45 fits u64
#include "core9.h"
#include <map>
#include <set>
int main(int c,char**v){int cap=atoi(v[1]);char id[64];mt19937 r(5);while(scanf("%63s",id)==1){Board b;int E;scanf("%d %d %d",&b.W,&b.xw,&E);for(int i=0;i<E;i++){Edge e;scanf("%d %d %d %d",&e.ow,&e.op,&e.iw,&e.ip);b.e.push_back(e);}for(int i=0;i<b.W;i++)scanf("%d",&b.pair[i]);for(int i=0;i<b.W;i++)for(int j=0;j<4;j++)scanf("%d",&b.init[i][j]);for(int i=0;i<E;i++){int n;scanf("%d",&n);b.route.push_back(vector<int>(n));}b.build();
 Sim q(b);Graph g;if(!g.explore(q,cap)){printf("%s over cap\n",id);continue;}int n=g.st.size();long dead=0;for(int d:g.dist)dead+=d<0;
 Pot P(b);vector<int>pot(n);for(int i=0;i<n;i++)pot[i]=P.of(b,q.dec(g.st[i]));int NP=q.people(q.dec(g.st[0]));
 printf("== %s min %.1f states %d dead %.3f",id,g.L/2.,n,dead/(double)n);

 puts("");map<int,int>mv;Sim qq(b);qq.quarter=true;Hash h(20);for(int i=0;i<n;i++)*h.get(g.st[i])=i;
 auto idx=[&](St t){int*v=h.get(q.enc(t));return *v;};auto nm=[&](int a){string z;z+="ABCDE"[a/2];z+=a&1?'+':'-';return z;};
 char*sol=strdup(v[2]);St s;q.start(s);string pre;int turn=0;for(char*t=strtok(sol," ");t;t=strtok(0," ")){turn++;
  for(int a:qq.actions()){St x=s;if(!qq.move(x,a/2,a&1?1:-1))continue;int k=idx(x);if(k<0){printf("?");continue;}
   if(g.dist[k]>=0){if(nm(a)!=t)printf("turn %d %s ok +%.1f\n",turn,nm(a).c_str(),1+(g.dist[k]-g.dist[idx(s)])/2.);continue;}
   // dead: quarter-turn play that rescues most / lasts
   vector<u64>st={q.enc(x)};vector<int>par={-1},ac={a},d={1};set<u64>seen={st[0]};int best=0,bv=-1e9;for(size_t j=0;j<st.size()&&j<60000;j++){St c0=q.dec(st[j]);int val=(NP-q.people(c0))*1000-P.of(b,c0)*2-d[j];if(val>bv)bv=val,best=j;for(int z:qq.actions()){St y=c0;if(!qq.move(y,z/2,z&1?1:-1))continue;u64 e=q.enc(y);if(seen.insert(e).second){st.push_back(e);par.push_back(j);ac.push_back(z);d.push_back(d[j]+1);}}}
   string w;for(int j=best;j>=0;j=par[j])w=nm(ac[j])+" "+w;St e=q.dec(st[best]);string l;for(int z:qq.actions()){St y=e;if(!qq.move(y,z/2,z&1?1:-1))l+=nm(z)+",";}
   printf("turn %d FATAL %s rescued %d after %d :: %s%s| next loses %s\n",turn,nm(a).c_str(),NP-q.people(e),d[best],pre.c_str(),w.c_str(),l.c_str());}
  int w=t[0]-'A';qq.move(s,w,t[1]=='+'?1:-1);pre+=string(t)+" ";}}}
