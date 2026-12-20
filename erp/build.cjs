'use strict';
// Build a portable HTML file. No CDN or runtime build dependency.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8').replace(/\r\n/g,'\n');
function build(config=null){
 if(config&&(!/^[a-z][a-z0-9-]{3,20}-(?:staging|test)$/.test(config.project)||!/^AIza[0-9A-Za-z_-]{35}$/.test(config.key)))
  throw Error('A dedicated -staging or -test project and public Firebase web key are required.');
 const hashes=[];
 let html=read('index.html').replace('<link rel="stylesheet" href="erp.css">',()=>'<style>'+read('erp.css')+'</style>');
 html=html.replace(/<script src="([^"]+)"><\/script>/g,(_,src)=>{
  let body=read(src);
  if(config&&src==='connection.js')body=body.replace('const config=null;',()=> 'const config='+JSON.stringify({project:config.project,key:config.key})+';');
  if(/<\/script/i.test(body))throw Error('Unexpected closing tag.');
  hashes.push("'sha256-"+crypto.createHash('sha256').update(body).digest('base64')+"'");
  return '<script>'+body+'</script>';
 });
 html=html.replace("script-src 'self'","script-src "+hashes.join(' '));
 if(config)html=html.replace("connect-src 'none'",'connect-src https://identitytoolkit.googleapis.com https://asia-south1-'+config.project+'.cloudfunctions.net');
 return html;
}
module.exports={build};
if(require.main===module){
 const config=process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3],'utf8')):null;
 const target=process.argv[2]||'NavyaMedico-ERP.html';
 if(!target.endsWith('.html'))throw Error('Expected .html output.');
 fs.writeFileSync(target,build(config));console.log('Built',target,config?.project||'offline only');
}
