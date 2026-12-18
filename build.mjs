import {build} from 'esbuild'
import {mkdirSync,readFileSync,copyFileSync,writeFileSync,readdirSync} from 'node:fs'

const pages=['index','start','join','dave','company']
const assets=['network.css','level.css','icon.svg','transfer.html','transfer.css',...pages.flatMap(p=>[p+'.html','share-'+p+'.jpg'])]
mkdirSync('dist',{recursive:true})
for (const name of assets) copyFileSync('public/'+name,'dist/'+name)
const result=await build({entryPoints:['src/app.js','src/transfer.js'],bundle:true,platform:'browser',format:'esm',target:'es2022',
  legalComments:'inline',outdir:'dist',metafile:true,minify:true})
const packages=new Set()
for(const path of Object.keys(result.metafile.inputs)){
  if(!path.startsWith('node_modules/'))continue
  if(!/^node_modules\/@noble\/(post-quantum|curves|hashes)\//.test(path))throw Error('Unexpected runtime dependency '+path)
  packages.add(path.split('/').slice(0,3).join('/'))
}
const text=path=>readFileSync(path,'utf8')
writeFileSync('dist/licenses.txt',[text('LICENSE'),...[...packages].sort().map(path=>{
  const {name,version}=JSON.parse(text(path+'/package.json'))
  return name+' '+version+'\n'+text(path+'/LICENSE')
})].join('\n\n'))
const files=[...assets,'app.js','transfer.js','licenses.txt']
for (const name of readdirSync('dist'))if(!files.includes(name))throw Error('Unrecognized output '+name)
console.log('Static browser build with '+packages.size+' bundled libraries.')
