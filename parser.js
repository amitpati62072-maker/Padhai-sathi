// Q: / A) / Ans: / Exp: format padhne wala code
export function parse(t){
 const out=[];let q=null,ctx=[],topic="",last=null,range=null;
 for(const raw of t.replace(/\r/g,"").split("\n")){
  const l=raw.trim();if(!l)continue;let m;
  if(m=l.match(/^Topic\s*:\s*(.*)/i)){topic=m[1];continue}
  if(m=l.match(/^Q\s*:\s*(.*)/i)){
   let s=m[1],n=s.match(/^(\d+)\.\s*/);const num=n?+n[1]:out.length+1;if(n)s=s.slice(n[0].length);
   let c=ctx.join("\n");if(c)range={c,to:(c.match(/\(\d+\s*-\s*(\d+)\)/)||[0,num])[1]*1};
   q={num,q:s,topic,ctx:range&&num<=range.to?range.c:"",o:{},ans:"",exp:""};out.push(q);ctx=[];last="q";continue}
  if(/^(निर्देश|अनुच्छेद|Directions?|Passage)/i.test(l)){ctx.push(l);last="ctx";continue}
  if(last==="ctx"){ctx.push(l);continue}
  if(!q)continue;
  if(m=l.match(/^([A-D])\s*[).]\s*(.*)/)){q.o[m[1]]=m[2];last=m[1]}
  else if(m=l.match(/^Ans\s*:\s*\(?([A-D])/i)){q.ans=m[1].toUpperCase();last="ans"}
  else if(m=l.match(/^Exp\s*:\s*(.*)/i)){q.exp=m[1];last="exp"}
  else if(last==="q"||last==="exp")q[last]+="\n"+l;
  else if(q.o[last]!==undefined)q.o[last]+=" "+l;
 }
 return out.filter(x=>Object.keys(x.o).length>1&&x.o[x.ans]!==undefined);
}

