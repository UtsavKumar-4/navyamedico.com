'use strict';
// Only the private catalogue records the link. No dealer price or approval
// metadata is copied to a retail product.
const ShopStock=(()=>{
  const requireThat=(v,msg)=>{if(!v)throw Error(msg);};
  const product=(rows,id)=>rows.find(p=>p.id===id);
  function price(p){
    if(p.sellPaise!=null)return p.sellPaise/100;
    const mrp=Number(p.mrp),discount=Number(p.discount||0);
    const net=Math.round(mrp*100)*(100-discount)/100;
    return p.exactPrice?Math.round(net)/100:Math.min(mrp,Math.round(mrp*(1-discount/100)));
  }
  function projections(retail,trade,item,store,sellPaise,remove=false){
    const old=product(trade,item.id);
    const save=(list,obj,drop)=>drop?list.filter(p=>p.id!==item.id):product(list,item.id)?
      list.map(p=>p.id===item.id?obj:p):[...list,obj];
    if(store==='wholesale_catalog'){
      requireThat(!old?.linkedRetail,'Edit this batch from the retail catalogue.');
      return {wholesale_catalog:save(trade,{...item,rx:false},remove)};
    }
    const changes={catalog:save(retail,item,remove)};
    if(remove||sellPaise==null){
      if(old?.linkedRetail)changes.wholesale_catalog=save(trade,null,true);
    }else{
      requireThat(!old||old.linkedRetail,'Conflicting private item ID.');
      requireThat(Number.isSafeInteger(sellPaise)&&sellPaise>0&&sellPaise<=Math.round(item.mrp*100),'Check wholesale price against MRP.');
      changes.wholesale_catalog=save(trade,{...item,rx:false,discount:0,sellPaise,linkedRetail:true},false);
    }
    return changes;
  }
  const allowed={Placed:['Confirmed','Cancelled'],Confirmed:['Packed','Cancelled'],Packed:['Out for Delivery','Delivered','Cancelled'],'Out for Delivery':['Delivered','Cancelled'],Delivered:[],Cancelled:[]};
  const next=status=>allowed[status]||[];
  function adjust(order,target,retail,trade,month){
    if(order.status===target)return {changes:{},patch:null};
    requireThat(next(order.status).includes(target),'Order status changed. Review the order again.');
    const confirm=target==='Confirmed',release=target==='Cancelled'&&order.stockApplied===true;
    const patch={status:target},changes={};
    if(!confirm&&!release)return {patch,changes};
    requireThat(!confirm||!order.stockApplied,'Already allocated.');
    const bulk=order.store==='wholesale';
    requireThat((bulk||order.store==='retail')&&order.userId&&Array.isArray(order.items)&&order.items.length>0&&order.items.length<=5,'Legacy order. Review manually.');
    const seen=new Set();
    let sum=0;
    const update=(key,rows,p,count)=>{
      requireThat(Number.isSafeInteger(p.stock)&&count>=0&&count<=10000000,'Insufficient or invalid stock.');
      if(!changes[key])changes[key]=rows.slice();
      changes[key][rows.indexOf(p)]={...p,stock:count};
    };
    for(const line of order.items){
      const {productId:id,qty}=line;
      requireThat(!seen.has(id)&&Number.isSafeInteger(qty)&&qty>0&&qty<=(bulk?1000:50),'Duplicate or invalid quantity.');
      seen.add(id);
      const a=product(retail,id),b=product(trade,id),p=bulk?b:a;
      requireThat(p&&p.name===line.name&&p.pack===line.pack,'Item missing or changed. Reconcile this order.');
      if(confirm){
        requireThat(!p.expiry||(/^\d{4}-(0[1-9]|1[0-2])$/.test(p.expiry)&&p.expiry>=month),'Invalid or expired batch.');
        requireThat(typeof line.price==='number'&&line.price===price(p)&&line.price>0&&line.price<=p.mrp,'Incorrect or outdated rate. Review with the buyer.');
        sum+=Math.round(line.price*100)*qty;
      }
      const stock=p.stock+(confirm?-qty:qty);
      if(b?.linkedRetail){
        requireThat(a&&a.stock===b.stock&&a.batch===b.batch&&a.expiry===b.expiry&&a.pack===b.pack&&a.name===b.name,'Linked stock mismatch. Reconcile the batch.');
        update('catalog',retail,a,stock);update('wholesale_catalog',trade,b,stock);
      }else if(bulk)update('wholesale_catalog',trade,p,stock);
      else update('catalog',retail,p,stock);
    }
    if(confirm)requireThat(sum/100===order.total&&sum>=(bulk?200000:50000),'Incorrect total or minimum order.');
    patch.stockApplied=confirm;
    return {patch,changes};
  }
  const needsRx=p=>!!p && (!!p.rx || p.category==='prescription');
  // A month-labelled batch remains current through the last day of that month in India.
  function expiryDays(month, now=Date.now()){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return Infinity;
    const [y,m]=month.split('-').map(Number);
    return Date.UTC(y,m,0)/86400000-Math.floor((now+19800000)/86400000);
  }
  return {price,projections,adjust,next,needsRx,expiryDays};
})();
if(typeof module!=='undefined')module.exports=ShopStock;
