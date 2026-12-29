// Settled quarter-turn model of authored outlet boards. Groups of four; pocket 0 empty,1 people,2 zombies.
#pragma once
#include <cstdint>
#include <vector>
#include <string>
#include <random>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <queue>
using namespace std; typedef uint64_t u64;
struct Edge{int ow,op,iw,ip;}; // corridor
struct Board{int W=0;vector<Edge>e;int xw=0;int pair[6];int init[6][4];
 vector<int> cell; vector<vector<int>> route; int exitCell=-1; int rows=4;
 Board(){memset(init,0,sizeof init);for(int&i:pair)i=-1;}
 int out[6][4],in[6][4]; // edge idx, -1 none, out -2 = exit
 void build(){memset(out,-1,sizeof out);memset(in,-1,sizeof in);out[xw][2]=-2;for(int i=0;i<(int)e.size();i++){out[e[i].ow][e[i].op]=i;in[e[i].iw][e[i].ip]=i;}}
};
struct St{uint8_t p[6][4];uint8_t q[10];uint8_t h;};
struct Sim{const Board&b;int NP=0,NZ=0;Sim(const Board&b):b(b){for(int w=0;w<b.W;w++)for(int i=0;i<4;i++){NP+=b.init[w][i]==1;NZ+=b.init[w][i]==2;}}
 int maxq=3;bool quarter=false;bool shortq=false;
 u64 enc(const St&s)const{u64 k=0;for(int w=0;w<b.W;w++)for(int i=0;i<4;i++)k=k<<2|s.p[w][i];for(size_t r=0;r<b.e.size();r++)k=k*7+s.q[r];return k<<b.W|s.h;}
 St dec(u64 k)const{St s;memset(&s,0,sizeof s);s.h=k&((1<<b.W)-1);k>>=b.W;for(int r=(int)b.e.size()-1;r>=0;r--){s.q[r]=(int)(k%7);k/=7;}for(int w=b.W-1;w>=0;w--)for(int i=3;i>=0;i--){s.p[w][i]=k&3;k>>=2;}return s;}
 int people(const St&s)const{int n=0;for(int w=0;w<b.W;w++)for(int i=0;i<4;i++)n+=s.p[w][i]==1;for(size_t r=0;r<b.e.size();r++)if(s.q[r]&&s.q[r]<4)n+=s.q[r];return n;}
 // false = someone lost / exit contaminated / corridor over capacity
 bool settle(St&s)const{for(int pass=0;pass<40;pass++){bool ch=false;
  for(size_t r=0;r<b.e.size();r++)if(s.q[r]&&!(s.h>>b.e[r].iw&1)){auto&t=s.p[b.e[r].iw][b.e[r].ip];bool z=s.q[r]>=4;
   if(t&&(t==2)!=z)return false; if(!t){t=z?2:1;s.q[r]--;if(s.q[r]==3)s.q[r]=0;ch=true;}}
  bool zout=false;
  for(int w=0;w<b.W;w++)if(!(s.h>>w&1))for(int i=0;i<4;i++){int o=b.out[w][i];uint8_t c=s.p[w][i];if(o==-1||!c)continue;
   if(o==-2){s.p[w][i]=0;ch=true;if(c==2)zout=true;continue;}
   uint8_t&q=s.q[o];if(q&&(q>=4)!=(c==2))return false; if(c==2)q=q?q+1:4;else q++;
   if((c==2?q-3:q)>(shortq&&(o>=(int)b.route.size()||b.route[o].empty())?1:maxq))return false; s.p[w][i]=0;ch=true;}
  if(zout&&people(s))return false;
  if(!ch)return true;}
  return false;}
 void rot(St&s,int w,int d)const{uint8_t t[4];memcpy(t,s.p[w],4);for(int i=0;i<4;i++)s.p[w][(i+d+4)%4]=t[i];}
 void hrot(St&s,int w,int d)const{if(s.h>>w&1){if(d>0)rot(s,w,1);}else if(d<0)rot(s,w,-1);s.h^=1<<w;}
 bool move(St&s,int w,int d)const{if(quarter){rot(s,w,d);if(b.pair[w]>=0)rot(s,b.pair[w],-d);return settle(s);}hrot(s,w,d);if(b.pair[w]>=0)hrot(s,b.pair[w],-d);return settle(s);}
 bool start(St&s)const{memset(&s,0,sizeof s);for(int w=0;w<b.W;w++)for(int i=0;i<4;i++)s.p[w][i]=b.init[w][i];St t=s;return settle(s)&&!memcmp(&t,&s,sizeof s);}
 vector<int> actions()const{vector<int>a;for(int w=0;w<b.W;w++)if(b.pair[w]<0||b.pair[w]>w){a.push_back(w*2);a.push_back(w*2+1);}return a;}
};
struct Hash{vector<u64>k;vector<int>v;u64 m;size_t n=0;Hash(int lg=12):k(1ull<<lg),v(1ull<<lg,-1),m((1ull<<lg)-1){}
 static uint64_t h(u64 y){uint64_t x=(uint64_t)y^(0ull*0x9E3779B97F4A7C15ull);x^=x>>31;x*=0x9E3779B97F4A7C15ull;x^=x>>29;x*=0xBF58476D1CE4E5B9ull;return x^x>>32;}
 int* get(u64 key){if(n*2>m){Hash o(0);o.k.assign((m+1)*2,0);o.v.assign((m+1)*2,-1);o.m=(m+1)*2-1;o.n=n;for(u64 i=0;i<=m;i++)if(v[i]>=0){u64 j=h(k[i])&o.m;while(o.v[j]>=0)j=(j+1)&o.m;o.k[j]=k[i];o.v[j]=v[i];}swap(*this,o);}
  u64 j=h(key)&m;while(v[j]>=0&&k[j]!=key)j=(j+1)&m;if(v[j]<0){k[j]=key;n++;}return &v[j];}
};
struct Graph{vector<u64>st;vector<int>to;/* n*A; -1 loss*/vector<int>dist,depth;int A=0;bool full=false;int L=-1;vector<int>act;
 bool explore(const Sim&m,int cap,int skip=-1){act=m.actions();if(skip>=0){vector<int>a;for(int x:act)if(x/2!=skip)a.push_back(x);act=a;}A=act.size();St s;if(!m.start(s))return false;Hash h;*h.get(m.enc(s))=0;st={m.enc(s)};depth={0};vector<int>wins;
  for(size_t i=0;i<st.size();i++){if((int)st.size()>cap)return false;St c=m.dec(st[i]);bool won=!m.people(c);if(won){wins.push_back(i);for(int a=0;a<A;a++)to.push_back(-2);continue;}
   for(int x:act){St t=c;if(!m.move(t,x/2,x&1?1:-1)){to.push_back(-1);continue;}u64 k=m.enc(t);int*v=h.get(k);if(*v<0){*v=st.size();st.push_back(k);depth.push_back(depth[i]+1);}to.push_back(*v);}}
  full=true;int n=st.size();dist.assign(n,-1);vector<int>head(n+1),src;for(int t:to)if(t>=0)head[t+1]++;for(int i=0;i<n;i++)head[i+1]+=head[i];src.resize(head[n]);auto pos=head;for(int i=0;i<n;i++)for(int a=0;a<A;a++){int t=to[i*(long)A+a];if(t>=0)src[pos[t]++]=i;}
  vector<int>q=wins;for(int w:wins)dist[w]=0;for(size_t i=0;i<q.size();i++)for(int j=head[q[i]];j<head[q[i]+1];j++)if(dist[src[j]]<0){dist[src[j]]=dist[q[i]]+1;q.push_back(src[j]);}
  L=dist[0];return true;}
};
inline int minimum(const Sim&m,int cap,bool&exact){St s;exact=false;if(!m.start(s))return -1;Hash h(16);*h.get(m.enc(s))=0;vector<u64>st={m.enc(s)};vector<int>dep={0};auto act=m.actions();for(size_t i=0;i<st.size();i++){if((int)st.size()>cap)return dep[i];St c=m.dec(st[i]);if(!m.people(c)){exact=true;return dep[i];}for(int x:act){St t=c;if(!m.move(t,x/2,x&1?1:-1))continue;u64 k=m.enc(t);int*v=h.get(k);if(*v<0){*v=st.size();st.push_back(k);dep.push_back(dep[i]+1);}}}return -1;}
// lone-group distance ignoring everybody else
struct Pot{int d[6][4],r[10];Pot(const Board&b){for(auto&x:d)for(int&y:x)y=99;for(int it=0;it<60;it++)for(int w=0;w<b.W;w++)for(int i=0;i<4;i++){for(int s:{1,3}){int j=(i+s)&3,o=b.out[w][j];int v=o==-2?0:o>=0?d[b.e[o].iw][b.e[o].ip]:d[w][j];d[w][i]=min(d[w][i],min(99,v+1));}}
  for(size_t i=0;i<b.e.size();i++)r[i]=d[b.e[i].iw][b.e[i].ip];}
 int of(const Board&b,const St&s)const{int t=0;for(int w=0;w<b.W;w++)for(int i=0;i<4;i++)if(s.p[w][i]==1)t+=s.h>>w&1?d[w][i]+d[w][(i+1)&3]:2*d[w][i];for(size_t i=0;i<b.e.size();i++)if(s.q[i]&&s.q[i]<4)t+=s.q[i]*(2*r[i]+1);return t;}};
struct Metrics{int L=0,n=0;double dead=0;int traps=0,tempt=0,lossOpts=0;int maxrun=0,switches=0;int per[6]={};double rnd=0;double plan[4]={};int back=0;vector<int>sol;double score=0;int rep=0;int H=0;bool Hx=false;};
inline double randomBot(const Graph&g,int trials,int budget,mt19937&r){int w=0;for(int t=0;t<trials;t++){int s=0,prev=-1;for(int i=0;i<budget;i++){int c[12],n=0;for(int a=0;a<g.A;a++){int x=g.to[s*(long)g.A+a];if(x>=0&&x!=prev&&x!=s)c[n++]=x;}if(!n)break;prev=s;s=c[r()%n];if(g.dist[s]==0){w++;break;}}}return w/(double)trials;}
// commits to the most progressed safe position within h turns
inline double planner(const Graph&g,const vector<int>&pot,int h,int trials,mt19937&r){int wins=0;vector<int>mark(g.st.size(),-1);int stamp=0;
 for(int t=0;t<trials;t++){int s=0;vector<char>seen(g.st.size());seen[0]=1;for(int step=0;step<120;step++){stamp++;vector<int>q={s};mark[s]=stamp;size_t lo=0;int best=1e9,cnt=0,pick=-1;for(int d=0;d<h;d++){size_t hi=q.size();for(;lo<hi;lo++)for(int a=0;a<g.A;a++){int x=g.to[q[lo]*(long)g.A+a];if(x<0||mark[x]==stamp)continue;mark[x]=stamp;q.push_back(x);if(seen[x])continue;int v=pot[x];if(v<best){best=v;cnt=1;pick=x;}else if(v==best&&r()%++cnt==0)pick=x;}}
   if(pick<0)break;s=pick;seen[s]=1;if(g.dist[s]==0){wins++;break;}}}
 return wins/(double)trials;}
inline Metrics measure(const Board&b,const Sim&m,const Graph&g,mt19937&r,bool deep){Metrics x;x.L=g.L;x.n=g.st.size();int dead=0;for(int d:g.dist)dead+=d<0;x.dead=dead/(double)x.n;Pot P(b);vector<int>pot(g.st.size());for(size_t i=0;i<pot.size();i++)pot[i]=P.of(b,m.dec(g.st[i]));
 int s=0,last=-1,run=0,low=pot[0];while(g.dist[s]>0){int pick=-1;int cnt=0;for(int a=0;a<g.A;a++){int t=g.to[s*(long)g.A+a];if(t<0){x.lossOpts++;continue;}if(g.dist[t]<0){x.traps++;if(pot[t]<=pot[s])x.tempt++;}else if(g.dist[t]==g.dist[s]-1&&r()%++cnt==0)pick=a;}
  int mv=g.act[pick];x.sol.push_back(mv);if(mv==last)run++;else{run=1;x.switches++;}last=mv;x.maxrun=max(x.maxrun,run);x.per[mv/2]++;if(b.pair[mv/2]>=0)x.per[b.pair[mv/2]]++;int t=g.to[s*g.A+pick];if(pot[t]>low)x.back++;low=min(low,pot[t]);s=t;}
 x.rnd=randomBot(g,100,x.L*6,r);if(deep){int hs[4]={3,5,7,9};for(int i=0;i<4;i++)x.plan[i]=planner(g,pot,hs[i],12,r);}
 return x;}
inline void print(FILE*f,const Board&b,const Metrics&x){fprintf(f,"{\"score\":%.2f,\"rep\":%d,\"H\":%d,\"Hx\":%d,\"L\":%d,\"n\":%d,\"dead\":%.3f,\"traps\":%d,\"tempt\":%d,\"lossOpts\":%d,\"run\":%d,\"sw\":%d,\"back\":%d,\"rnd\":%.2f,\"plan\":[%.2f,%.2f,%.2f,%.2f],\"per\":[",x.score,x.rep,x.H,x.Hx,x.L,x.n,x.dead,x.traps,x.tempt,x.lossOpts,x.maxrun,x.switches,x.back,x.rnd,x.plan[0],x.plan[1],x.plan[2],x.plan[3]);for(int i=0;i<b.W;i++)fprintf(f,"%s%d",i?",":"",x.per[i]);
 fprintf(f,"],\"W\":%d,\"rows\":%d,\"xw\":%d,\"exitCell\":%d,\"cells\":[",b.W,b.rows,b.xw,b.exitCell);for(size_t i=0;i<b.cell.size();i++)fprintf(f,"%s%d",i?",":"",b.cell[i]);fprintf(f,"],\"edges\":[");for(size_t i=0;i<b.e.size();i++)fprintf(f,"%s[%d,%d,%d,%d]",i?",":"",b.e[i].ow,b.e[i].op,b.e[i].iw,b.e[i].ip);fprintf(f,"],\"routes\":[");for(size_t i=0;i<b.route.size();i++){fprintf(f,"%s[",i?",":"");for(size_t j=0;j<b.route[i].size();j++)fprintf(f,"%s%d",j?",":"",b.route[i][j]);fprintf(f,"]");}fprintf(f,"],\"pair\":[");for(int i=0;i<b.W;i++)fprintf(f,"%s%d",i?",":"",b.pair[i]);fprintf(f,"],\"init\":[");for(int i=0;i<b.W;i++)fprintf(f,"%s[%d,%d,%d,%d]",i?",":"",b.init[i][0],b.init[i][1],b.init[i][2],b.init[i][3]);fprintf(f,"],\"sol\":[");for(size_t i=0;i<x.sol.size();i++)fprintf(f,"%s[%d,%d]",i?",":"",x.sol[i]/2,x.sol[i]&1?1:-1);fprintf(f,"]}\n");fflush(f);}
