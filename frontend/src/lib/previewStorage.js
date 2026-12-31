// Keep large generated previews in this browser without publishing them.
const database = () => new Promise((resolve,reject)=>{
  const request=indexedDB.open('college-timetable-previews',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('previews');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});

async function access(mode, operation) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('previews',mode);
    const request=operation(tx.objectStore('previews'));
    tx.oncomplete=()=>{db.close();resolve(request.result);};
    tx.onerror=tx.onabort=()=>{db.close();reject(tx.error || request.error);};
  });
}
export const readPreview = key => access('readonly',store=>store.get(key));
let writes=Promise.resolve();
export const writePreview = (key,value) => {
  const next=writes.catch(()=>{}).then(()=>access('readwrite',store=>value ? store.put(value,key) : store.delete(key)));
  writes=next;
  return next;
};
