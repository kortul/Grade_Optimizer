#include <algorithm>
using namespace std;
extern "C" void draw(int W,int H,int N,double* a,unsigned char* im,double* z){
for(;N--;a+=12){
double u=a[3]-a[0],v=a[4]-a[1],r=a[6]-a[0],s=a[7]-a[1],d=u*s-v*r;if(abs(d)<1e-9)continue;
for(int y=max(0,int(min({a[1],a[4],a[7]})));y<=min(H-1,int(max({a[1],a[4],a[7]})));y++)
for(int x=max(0,int(min({a[0],a[3],a[6]})));x<=min(W-1,int(max({a[0],a[3],a[6]})));x++){
double i=((x-a[0])*s-(y-a[1])*r)/d,j=((y-a[1])*u-(x-a[0])*v)/d;if(i<0||j<0||i+j>1)continue;
double h=a[2]*(1-i-j)+a[5]*i+a[8]*j;int p=y*W+x;if(h>z[p]){z[p]=h;for(int k=0;k<3;k++)im[3*p+k]=a[9+k];}
}}}
