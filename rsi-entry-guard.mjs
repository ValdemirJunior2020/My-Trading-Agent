// Experimental anti-chase entry check. RSI uses completed 5-minute candles.
// High RSI alone is not a veto: require the breakout candle to retain at least
// 70% of its own range at close. Do not modify exits or existing positions.
export const RSI_ELEVATED=70;
export const RSI_MIN_CLOSE_LOCATION=0.70;
export function assessRsiEntry(metrics){
 const rsi=metrics?.rsi, closeLocation=metrics?.closeLocation;
 const valid=Number.isFinite(rsi)&&rsi>=0&&rsi<=100&&Number.isFinite(closeLocation)&&closeLocation>=0&&closeLocation<=1;
 if(!valid)return {decision:'BLOCKED',blocked:true,reason:'RSI or candle close location unavailable',rsi:null,closeLocation:null};
 const elevated=rsi>RSI_ELEVATED,weak=closeLocation<RSI_MIN_CLOSE_LOCATION;
 return {decision:elevated&&weak?'WAIT':elevated?'CONFIRMED_MOMENTUM':'NORMAL',blocked:elevated&&weak,reason:elevated&&weak?'Elevated RSI with weak breakout close':elevated?'Elevated RSI with strong breakout close':'RSI not elevated',rsi,closeLocation};
}

