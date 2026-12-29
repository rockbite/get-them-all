// full reachable graph with sealed 45-degree stops; E<=6 so 7^6*2^45 fits u64
#include "core9.h"
#include <map>
#include <set>
int main(int c,char**v){int cap=atoi(v[1]);char id[64];mt19937 r(5);while(scanf("%63s",id)==1){Board b;int E;scanf("%d %d %d",&b.W,&b.xw,&E);for(int i=0;i<E;i++){Edge e;scanf("%d %d %d %d",&e.ow,&e.op,&e.iw,&e.ip);b.e.push_back(e);}for(int i=0;i<b.W;i++)scanf("%d",&b.pair[i]);for(int i=0;i<b.W;i++)for(int j=0;j<4;j++)scanf("%d",&b.init[i][j]);for(int i=0;i<E;i++){int n;scanf("%d",&n);b.route.push_back(vector<int>(n));}b.build();
 Sim q(b);Graph g;if(!g.explore(q,cap)){printf("%s over cap\n",id);continue;}int n=g.st.size();long dead=0;for(int d:g.dist)dead+=d<0;
 Pot P(b);vector<int>pot(n);for(int i=0;i<n;i++)pot[i]=P.of(b,q.dec(g.st[i]));int NP=q.people(q.dec(g.st[0]));
 printf("== %s min %.1f states %d dead %.3f",id,g.L/2.,n,dead/(double)n);
 // sample shortest paths: positions offering a quiet fatal half or quarter turn
 double cs=0,ls=0,ks=0;int best=99;for(int t=0;t<20;t++){int s=0,cov=0,last=0,turn=0;set<int>k;while(g.dist[s]){turn++;vector<int>o;bool tr=false;for(int a=0;a<g.A;a++){int x=g.to[s*(long)g.A+a];if(x<0)continue;if(g.dist[x]==g.dist[s]-1)o.push_back(x);if(g.dist[x]<0){tr=true;k.insert(a);}else{int y=g.to[x*(long)g.A+a];if(y>=0&&g.dist[y]<0){tr=true;k.insert(a);}}}if(tr)cov++,last=turn;s=o[r()%o.size()];}cs+=cov;ls+=last;ks+=k.size();best=min(best,cov);}
 printf(" | fatal-quiet halfsteps avg %.1f (min %d) last %.1f of %d kinds %.1f",cs/20,best,ls/20,g.L,ks/20);
 printf(" | planner(half-turns):");for(int h:{4,8,12,16,20})printf(" %d:%.2f",h,planner(g,pot,h,n>5000000?5:12,r));
 printf(" random %.4f\n",randomBot(g,2000,g.L*20,r));fflush(stdout);}}
