import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compareLinearClaim} from '../Main program/Web/experiments/linear-witness.mjs';

const axes=['ct','x','y'];
const vec=[1,0,0];
const close=(a,b,error=1e-12)=>assert.ok(Math.abs(a-b)<error,`${a} vs ${b}`);

function boost(x,y,relativistic) {
    const g=relativistic?1/Math.sqrt(1-x*x-y*y):1;
    const k=relativistic?g*g/(g+1):0;
    // Active boost acting on a column (ct,x,y); for Galilean boosts keep ct absolute.
    return [
        ['ct','ct',g],['ct','x',relativistic?g*x:0],['ct','y',relativistic?g*y:0],
        ['x','ct',g*x],['x','x',1+k*x*x],['x','y',k*x*y],
        ['y','ct',g*y],['y','x',k*x*y],['y','y',1+k*y*y]
    ];
}
const values=v=>new Map(axes.map((axis,i)=>[axis,v[i]]));
function residual(velocities,relativistic) {
    const steps=['first','second'],rules=new Map(steps.map((id,i)=>[id,boost(...velocities[i],relativistic)]));
    const check=(output,vector)=>compareLinearClaim({axes,steps,views:[rules,rules],
        claim:{output,inputs:values(vector),expected:0}}).left.value;
    const [t,x,y]=axes.map(axis=>check(axis,vec));
    rules.set('cancel',boost(-x/t,-y/t,relativistic));
    steps.push('cancel');
    // Only after the composed transform has been computed, check for rotation.
    const [t0,x0,y0]=axes.map(axis=>check(axis,vec));
    close(t0,1);close(x0,0);close(y0,0);
    const a=check('x',[0,1,0]),b=check('y',[0,1,0]);
    const c=check('x',[0,0,1]),d=check('y',[0,0,1]);
    close(a*a+b*b,1);close(c*c+d*d,1);close(a*c+b*d,0);close(a*d-b*c,1);
    return Math.atan2(b,a);
}
test('the same ordered operations produce a residual rotation only for nonparallel Lorentz boosts',()=>{
    const x=[.3,0],y=[0,.4],angle=residual([x,y],true);
    const gx=1/Math.sqrt(1-.3**2),gy=1/Math.sqrt(1-.4**2);
    const rapidityOracle=Math.atan(gx*gy*.3*.4/(gx+gy));
    close(angle,rapidityOracle);
    close(angle,.0640677324,1e-10);
    close(residual([y,x],true),-angle);
    close(residual([x,[.4,0]],true),0);
    close(residual([x,y],false),0);
    close(residual([y,x],false),0);
});
test('the rotational defect vanishes in the Galilean limit with coefficient vx vy / 2',()=>{
    const trials=[2,4,8,16].map(c=>c*c*residual([[.3/c,0],[0,.4/c]],true));
    for(let i=1;i<trials.length;i++) assert.ok(Math.abs(trials[i]-.06)<Math.abs(trials[i-1]-.06));
    close(trials.at(-1),.06,2e-5);
});
