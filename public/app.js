const TOOLS = {
  resumo:{name:"Resumir texto",price:0.99,desc:"Transforma um texto longo em um resumo objetivo."},
  anuncio:{name:"Criar anúncio",price:1.99,desc:"Cria título, descrição e chamada para ação."},
  legenda:{name:"Legenda para Instagram",price:0.99,desc:"Cria uma legenda curta e pronta para publicar."},
  curriculo:{name:"Melhorar currículo",price:2.99,desc:"Reescreve o conteúdo do currículo de forma profissional."},
  audio:{name:"Resumir áudio",price:1.49,desc:"Versão inicial: cole a transcrição do áudio."},
  pdf:{name:"Resumir PDF",price:1.49,desc:"Versão inicial: cole o texto extraído do PDF."}
};

let selected = null;
let pollTimer = null;

const $ = (id)=>document.getElementById(id);
const money = v=>v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});

function openTool(id){
  selected = {...TOOLS[id], id, prompt:$("prompt").value.trim()};
  $("sheetTitle").textContent = selected.name;
  $("sheetDescription").textContent = selected.desc;
  $("sheetPrice").textContent = money(selected.price);
  $("pixArea").classList.add("hidden");
  $("sheetBackdrop").classList.remove("hidden");
}

document.querySelectorAll("[data-tool]").forEach(el=>{
  el.addEventListener("click",()=>openTool(el.dataset.tool));
});

$("analyzeBtn").onclick=()=>{
  const text=$("prompt").value.trim();
  if(!text)return;
  const s=text.toLowerCase();
  const id=s.includes("curr")?"curriculo":s.includes("anún")||s.includes("vender")?"anuncio":s.includes("instagram")||s.includes("legenda")?"legenda":"resumo";
  openTool(id);
};

$("closeSheet").onclick=()=>{$("sheetBackdrop").classList.add("hidden");clearInterval(pollTimer)};
$("sheetBackdrop").addEventListener("click",e=>{if(e.target===$("sheetBackdrop"))$("closeSheet").click()});

$("payPix").onclick=async()=>{
  if(!selected)return;
  const email=$("payerEmail").value.trim();
  if(!email || !email.includes("@")){alert("Digite um e-mail válido.");return}
  $("payPix").disabled=true;$("payPix").textContent="Gerando Pix...";
  try{
    const r=await fetch("/api/create-pix",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
      tool:selected.id,email,prompt:selected.prompt
    })});
    const data=await r.json();
    if(!r.ok)throw new Error(data.error||"Erro ao gerar Pix");
    $("pixCode").value=data.qr_code||"";
    if(data.qr_code_base64)$("qrImg").src=`data:image/png;base64,${data.qr_code_base64}`;
    $("pixArea").classList.remove("hidden");
    $("paymentStatus").textContent="Aguardando pagamento...";
    startPolling(data.order_id);
  }catch(e){alert(e.message)}
  finally{$("payPix").disabled=false;$("payPix").textContent="Pagar com Pix"}
};

function startPolling(orderId){
  clearInterval(pollTimer);
  pollTimer=setInterval(async()=>{
    try{
      const r=await fetch(`/api/order/${encodeURIComponent(orderId)}`);
      const d=await r.json();
      if(d.paid){
        clearInterval(pollTimer);
        $("paymentStatus").textContent="Pagamento aprovado. Executando...";
        await runTask(d.task_token);
      }
    }catch{}
  },3000);
}

async function runTask(taskToken){
  const r=await fetch("/api/run-task",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({task_token:taskToken})});
  const d=await r.json();
  if(!r.ok){$("paymentStatus").textContent=d.error||"Erro ao executar.";return}
  $("resultText").textContent=d.result;
  $("resultBox").classList.remove("hidden");
  $("sheetBackdrop").classList.add("hidden");
  window.scrollTo({top:document.body.scrollHeight,behavior:"smooth"});
}

$("copyPix").onclick=()=>navigator.clipboard.writeText($("pixCode").value);
$("copyResult").onclick=()=>navigator.clipboard.writeText($("resultText").textContent);

if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js");
