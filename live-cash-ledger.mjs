// Internal normalized evidence contract, NOT a Robinhood wire schema.
// An authenticated adapter must establish completeness, provenance and the
// broker's cash/settlement semantics before providing these inputs.
// Never infer settled cash or deposits from portfolio value or paper history.
const cents=v=>Number.isSafeInteger(v)&&v>=0;
const id=v=>typeof v==='string'&&v.length>0&&v.length<=256;
export function reconcileLiveCash({accountNumber,openedAt,now=Date.now(),snapshot,ledger}={}){
 const blocked=reason=>({status:'BLOCKED',reason,executionEnabled:false,fundedBaseCents:null,settledCashCents:null});
 if(!id(accountNumber)||!Number.isFinite(openedAt)||!Number.isFinite(now)||openedAt>now||!snapshot||!ledger||snapshot.accountNumber!==accountNumber||ledger.accountNumber!==accountNumber||snapshot.currency!=='USD'||ledger.currency!=='USD')return blocked('ACCOUNT_SCOPE_UNVERIFIED');
 const checked=snapshot.checkedAt;
 if(!Number.isFinite(checked)||checked>now||now-checked>15000||ledger.complete!==true||ledger.from!==openedAt||ledger.through!==checked||!Array.isArray(ledger.entries))return blocked('INCOMPLETE_OR_STALE_LEDGER');
 if(![snapshot.cashCents,snapshot.settledCashCents,snapshot.unleveragedBuyingPowerCents].every(cents))return blocked('CASH_OR_SETTLEMENT_UNVERIFIED');
 // Values are signed by kind, not free-form deltas. An unsettled credit is
 // not spendable; a posted debit reduces settled cash immediately.
 // Pending/failed/reversed cash movements are not accepted as final evidence.
 const kinds=new Set(['DEPOSIT','WITHDRAWAL','BUY','SELL','FEE']);
 const seen=new Set();let cash=0n,settled=0n,funding=0n;
 const events=[...ledger.entries].sort((a,b)=>(a?.postedAt??0)-(b?.postedAt??0));
 for(const e of events){
  if(!e||e.accountNumber!==accountNumber||!id(e.id)||seen.has(e.id)||!kinds.has(e.kind)||!cents(e.amountCents)||e.amountCents===0||!Number.isFinite(e.postedAt)||e.postedAt<openedAt||e.postedAt>checked||!['SETTLED','UNSETTLED'].includes(e.settlement))return blocked('INVALID_OR_DUPLICATE_CASH_EVENT');
  seen.add(e.id);
  if(['DEPOSIT','WITHDRAWAL'].includes(e.kind)&&e.settlement!=='SETTLED')return blocked('EXTERNAL_MOVEMENT_NOT_FINAL');
  const credit=e.kind==='DEPOSIT'||e.kind==='SELL',amount=BigInt(e.amountCents),delta=credit?amount:-amount;
  cash+=delta;if(!credit||e.settlement==='SETTLED')settled+=delta;
  if(e.kind==='DEPOSIT'||e.kind==='WITHDRAWAL')funding+=delta;
  if(cash<0n||settled<0n||funding<0n)return blocked('NEGATIVE_OR_BORROWED_CASH');
 }
 if(cash!==BigInt(snapshot.cashCents)||settled!==BigInt(snapshot.settledCashCents))return blocked('BROKER_CASH_MISMATCH');
 if(funding<=0n||funding>BigInt(Number.MAX_SAFE_INTEGER))return blocked('INVALID_NET_FUNDING');
 return {status:'RECONCILED_NORMALIZED_EVIDENCE',executionEnabled:false,fundedBaseCents:Number(funding),settledCashCents:Number(settled),cashCents:Number(cash),unsettledCreditCents:Number(cash-settled),unleveragedBuyingPowerCents:snapshot.unleveragedBuyingPowerCents,entryCount:seen.size};
}
