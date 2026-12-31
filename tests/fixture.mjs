// Fictional input for the official component. Nothing is read from a user profile.
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const {sessionView}=await import(pathToFileURL(join(process.argv[2],'session-data.mjs')));
const rows=Array.from({length:14},(_,i)=>({at:Date.UTC(2024,0,1,4,4,0)+i*17000,model:i<5?'gpt-6.2-sol':'gpt-6.3-astra',input:10000+i*900,output:140+i*19,reasoning:22+i*3,cached:[7800,10000,9100,11700,12400,1200,13700,15500,14200,15320,16800,17000,18500,19900][i],ttft:i%3===1?1890+50*i:null,total:10140+919*i}));
const rates=[36,48,43,46,33,13,41,35,44,46,32,55,48,50];
const samples=rows.map((row,i)=>({tokens:row.output,ms:Math.round(1000*row.output/rates[i]),rate:rates[i],at:row.at}));
const sum=key=>rows.reduce((s,r)=>s+r[key],0);
const input=sum('input'),cached=sum('cached'),out=sum('output');
const sample=sessionView({turns:5,calls:12,failures:0,retries:1,model:'gpt-6.3-astra',speedAvg:39.4,peak:55,latest:50,modelMs:samples.reduce((s,r)=>s+r.ms,0),toolMs:32000},{total:input+out,input,cached,output:out,reasoning:sum('reasoning'),requests:14,hit:cached*100/input},rows,samples,[{telemetry:{totalTokens:12457,inputTokens:1870,cacheReadTokens:9230,requestCount:3,toolCount:1},costUsd:.07}]);
console.log(JSON.stringify(sample));
