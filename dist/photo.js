export function blobData(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Could not read this photo.'));r.readAsDataURL(blob);});}
async function withImage(blob,fn){
 const url=URL.createObjectURL(blob),img=new Image();
 try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('This browser could not open the image. Try JPEG, PNG, or WebP.'));img.src=url;});return await fn(img);}finally{URL.revokeObjectURL(url);}
}
export async function preparePhoto(file){
 if(!file?.size||file.size>35*1024*1024)throw Error('Choose a photo smaller than 35 MB.');
 if(file.type&&!file.type.startsWith('image/'))throw Error('Choose a JPEG, PNG, WebP, or another supported image.');
 return withImage(file,async img=>{
  const c=document.createElement('canvas'),s=Math.min(1,1440/Math.max(img.naturalWidth,img.naturalHeight));
  c.width=Math.max(1,Math.round(img.naturalWidth*s));c.height=Math.max(1,Math.round(img.naturalHeight*s));
  const ctx=c.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  const blob=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Unable to prepare this image.')),'image/jpeg',.84));
  return {data:await blobData(blob),blob};
 });
}
export function imagePixels(blob){return withImage(blob,img=>{
 const c=document.createElement('canvas');c.width=c.height=224;const side=Math.min(img.width,img.height);const ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,224,224);return ctx.getImageData(0,0,224,224);
});}
export async function imageBlob(src){const r=await fetch(src);if(!r.ok)throw Error('Photo unavailable.');return r.blob();}
