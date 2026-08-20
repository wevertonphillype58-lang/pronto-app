const TOOL_CATALOG = {
  resumo:{name:"Resumir texto",price:"0.99",prompt:"Resuma o conteúdo do usuário em português do Brasil. Seja objetivo, claro e útil."},
  anuncio:{name:"Criar anúncio",price:"1.99",prompt:"Crie um anúncio de venda em português do Brasil com título, descrição curta, benefícios e CTA. Não invente características não fornecidas."},
  legenda:{name:"Legenda para Instagram",price:"0.99",prompt:"Crie uma legenda de Instagram natural em português do Brasil, com CTA curto e sem excesso de hashtags."},
  curriculo:{name:"Melhorar currículo",price:"2.99",prompt:"Reescreva o texto fornecido como conteúdo profissional de currículo, sem inventar experiência, formação ou dados."},
  audio:{name:"Resumir áudio",price:"1.49",prompt:"O conteúdo fornecido é uma transcrição. Faça um resumo objetivo em português do Brasil."},
  pdf:{name:"Resumir PDF",price:"1.49",prompt:"O conteúdo fornecido veio de um documento. Faça resumo estruturado e pontos principais em português do Brasil."}
};

const json = (data,status=200)=>new Response(JSON.stringify(data),{
  status,headers:{"content-type":"application/json;charset=utf-8","cache-control":"no-store"}
});

async function supabase(env,path,options={}){
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`,{
    ...options,
    headers:{
      "apikey":env.SUPABASE_SERVICE_ROLE_KEY,
      "authorization":`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "content-type":"application/json",
      "prefer":"return=representation",
      ...(options.headers||{})
    }
  });
}

async function createPix(request,env){
  const body=await request.json();
  const tool=TOOL_CATALOG[body.tool];

  if(!tool)return json({error:"Ferramenta inválida."},400);
  if(!body.email || !String(body.email).includes("@"))return json({error:"E-mail inválido."},400);

  const localId=crypto.randomUUID();
  const externalReference=`pronto_${localId.replaceAll("-","_")}`;
  const idempotency=crypto.randomUUID();

  const mpBody={
    transaction_amount:Number(tool.price),
    description:tool.name,
    payment_method_id:"pix",
    external_reference:externalReference,
    payer:{email:body.email}
  };

  const mp=await fetch("https://api.mercadopago.com/v1/payments",{
    method:"POST",
    headers:{
      "authorization":`Bearer ${env.MP_ACCESS_TOKEN}`,
      "content-type":"application/json",
      "x-idempotency-key":idempotency
    },
    body:JSON.stringify(mpBody)
  });

  const mpData=await mp.json();

  if(!mp.ok){
    console.log(JSON.stringify({event:"mp_create_error",status:mp.status,data:mpData}));
    return json({error:"O Mercado Pago recusou a criação do Pix.",details:mpData},502);
  }

  const paymentId=String(mpData.id);
  const transactionData=mpData.point_of_interaction?.transaction_data||{};
  const qrCode=transactionData.qr_code||"";
  const qrBase64=transactionData.qr_code_base64||"";

  const record={
    id:localId,
    mp_payment_id:paymentId,
    external_reference:externalReference,
    tool_id:body.tool,
    amount:Number(tool.price),
    payer_email:body.email,
    user_prompt:String(body.prompt||"").slice(0,12000),
    status:"pending"
  };

  const db=await supabase(env,"orders",{
    method:"POST",
    body:JSON.stringify(record)
  });

  if(!db.ok){
    console.log(JSON.stringify({
      event:"db_insert_error",
      status:db.status,
      text:await db.text()
    }));
  }

  return json({
    order_id:paymentId,
    qr_code:qrCode,
    qr_code_base64:qrBase64
  });
}

async function getMpOrder(env,id){
  const r=await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(id)}`,{
    headers:{"authorization":`Bearer ${env.MP_ACCESS_TOKEN}`}
  });
  return {ok:r.ok,status:r.status,data:await r.json()};
}

function isPaid(mpOrder){
  const status=String(mpOrder.status||"").toLowerCase();
  const detail=String(mpOrder.status_detail||"").toLowerCase();
  return status==="approved" || detail==="accredited";
}

async function orderStatus(env,id){
  const mp=await getMpOrder(env,id);
  if(!mp.ok)return json({error:"Pedido não encontrado."},404);
  const paid=isPaid(mp.data);
  let taskToken=null;

  if(paid){
    const lookup=await supabase(env,`orders?mp_payment_id=eq.${encodeURIComponent(id)}&select=*`);
    const rows=lookup.ok?await lookup.json():[];
    const order=rows[0];
    if(order){
      taskToken=order.task_token || crypto.randomUUID();
      await supabase(env,`orders?id=eq.${order.id}`,{
        method:"PATCH",
        body:JSON.stringify({status:"paid",task_token:taskToken,paid_at:new Date().toISOString()})
      });
    }
  }
  return json({paid,task_token:taskToken});
}

async function runTask(request,env){
  const {task_token}=await request.json();
  if(!task_token)return json({error:"Token ausente."},400);

  const lookup=await supabase(env,`orders?task_token=eq.${encodeURIComponent(task_token)}&select=*`);
  if(!lookup.ok)return json({error:"Erro ao validar o pedido."},500);
  const rows=await lookup.json();
  const order=rows[0];
  if(!order || order.status!=="paid")return json({error:"Pagamento não confirmado."},403);

  if(order.result)return json({result:order.result});
  const tool=TOOL_CATALOG[order.tool_id];
  if(!tool)return json({error:"Ferramenta inválida."},400);
  if(!order.user_prompt)return json({error:"Envie o conteúdo da tarefa antes de pagar."},400);

  const ai=await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast",{
    messages:[
      {role:"system",content:tool.prompt},
      {role:"user",content:order.user_prompt}
    ],
    max_tokens:700
  });

  const result=ai.response || ai.result?.response || String(ai);
  await supabase(env,`orders?id=eq.${order.id}`,{
    method:"PATCH",
    body:JSON.stringify({status:"completed",result,completed_at:new Date().toISOString()})
  });
  return json({result});
}

async function webhook(request,env){
  // A origem do webhook deve ser validada com a assinatura secreta configurada no Mercado Pago.
  // Este MVP também consulta a order diretamente antes de marcar pagamento como aprovado.
  const payload=await request.json().catch(()=>({}));
  const orderId=payload.data?.id || payload.id || payload.resource?.split("/").pop();
  if(orderId){
    const mp=await getMpOrder(env,String(orderId));
    if(mp.ok && isPaid(mp.data)){
      const lookup=await supabase(env,`orders?mp_payment_id=eq.${encodeURIComponent(orderId)}&select=id`);
      const rows=lookup.ok?await lookup.json():[];
      if(rows[0]){
        await supabase(env,`orders?id=eq.${rows[0].id}`,{
          method:"PATCH",
          body:JSON.stringify({status:"paid",paid_at:new Date().toISOString()})
        });
      }
    }
  }
  return new Response("ok");
}

export default {
  async fetch(request,env,ctx){
    try{
      const url=new URL(request.url);
      if(request.method==="POST" && url.pathname==="/api/create-pix")return await createPix(request,env);
      if(request.method==="GET" && url.pathname.startsWith("/api/order/"))return await orderStatus(env,decodeURIComponent(url.pathname.split("/").pop()));
      if(request.method==="POST" && url.pathname==="/api/run-task")return await runTask(request,env);
      if(request.method==="POST" && url.pathname==="/api/mercadopago/webhook")return await webhook(request,env);
      if(url.pathname.startsWith("/api/"))return json({error:"Rota não encontrada."},404);
      return env.ASSETS.fetch(request);
    }catch(error){
      console.log(JSON.stringify({event:"unhandled_error",message:error?.message||String(error)}));
      return json({error:"Erro interno."},500);
    }
  }
};