// Arithmetic on the exact binary values of finite IEEE 754 inputs.
// Representation: odd signed mantissa times 2^exponent (canonical zero).
export class ExactBitBudget extends Error {}

export function exactDyadic(maxBits) {
    const abs=m=>m<0n?-m:m;
    const bits=m=>m===0n?0:abs(m).toString(2).length;
    const zero={m:0n,e:0},one={m:1n,e:0};
    const buffer=new DataView(new ArrayBuffer(8));
    const normalize=(m,e)=>{
        if (!m) return zero;
        const n=abs(m);
        const shift=bits(n&-n)-1;
        m>>=BigInt(shift);
        if (bits(m)>maxBits) throw new ExactBitBudget();
        return {m,e:e+shift};
    };
    const read=value=>{
        buffer.setFloat64(0,value);
        const raw=buffer.getBigUint64(0);
        const exp=Number((raw>>52n)&2047n);
        const fraction=raw&((1n<<52n)-1n);
        const significand=exp===0?fraction:(1n<<52n)|fraction;
        return normalize(raw>>63n?-significand:significand,(exp||1)-1075);
    };
    const add=(a,b)=>{
        if (!a.m) return b;
        if (!b.m) return a;
        const e=Math.min(a.e,b.e),i=a.e-e,j=b.e-e;
        // Check width before shifting; one extra carry bit is possible.
        if (bits(a.m)+i>maxBits||bits(b.m)+j>maxBits) throw new ExactBitBudget();
        return normalize((a.m<<BigInt(i))+(b.m<<BigInt(j)),e);
    };
    const multiply=(a,b)=>{
        if (!a.m||!b.m) return zero;
        if (bits(a.m)+bits(b.m)>maxBits+1) throw new ExactBitBudget();
        return normalize(a.m*b.m,a.e+b.e);
    };
    const negate=a=>({m:-a.m,e:a.e});
    const within=(residual,tolerance)=>add({m:abs(residual.m),e:residual.e},negate(tolerance)).m<=0n;
    return {zero,one,read,add,multiply,negate,within,isZero:a=>!a.m,
        show:a=>({mantissa:String(a.m),exponent:a.e})};
}
