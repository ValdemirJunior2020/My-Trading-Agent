"""Offline Qlib experiment. No API keys, prediction export or execution."""
import contextlib
import json
import math
import sys
from importlib.metadata import version

def evaluate(data):
    import numpy as np
    import pandas as pd
    from qlib.contrib.model.linear import LinearModel
    from qlib.data.dataset import DatasetH
    from qlib.data.dataset.handler import DataHandlerLP

    rows = []
    for e in data["examples"]:
        f = e["features"]
        c = f["close"]
        features = [100*(c/f["priorHigh"]-1), 100*(c/f["ema9"]-1),
                    100*(f["ema9"]/f["ema21"]-1), math.log(f["relativeVolume"])]
        label = e["mark60m"]["returnPct"]
        if all(math.isfinite(x) for x in features+[label]):
            rows.append((e["date"], e["signalAt"], e["ticker"], features, label))
    dates = sorted({r[0] for r in rows})
    base = dict(engine="Qlib", version=version("pyqlib"), samples=len(rows), nights=len(dates))
    if len(dates) < 13:
        return dict(base, status="INSUFFICIENT_DATA", requiredNights=13, requiredTrainSamples=50, requiredTestSamples=20)
    split = max(10, int(len(dates)*0.8))
    train = [r for r in rows if r[0] < dates[split]]
    test = [r for r in rows if r[0] >= dates[split]]
    # Entire night is assigned to one side; same-session labels cannot cross the split.
    if len(train) < 50 or len(test) < 20 or len(dates)-split < 3:
        return dict(base, status="INSUFFICIENT_DATA", trainSamples=len(train), testSamples=len(test),
                    requiredTrainSamples=50, requiredTestSamples=20, requiredNights=13)
    idx = pd.MultiIndex.from_tuples([(pd.Timestamp(r[1]).tz_convert(None), r[2]) for r in rows],
                                    names=["datetime", "instrument"])
    cols = pd.MultiIndex.from_tuples([("feature", k) for k in ("breakout", "close_ema9", "ema_gap", "log_rvol")]+[("label","return60m")])
    df = pd.DataFrame([r[3]+[r[4]] for r in rows], index=idx, columns=cols).sort_index()
    if not df.index.is_unique:
        raise ValueError("Duplicate observations")
    bounds = lambda items: tuple(pd.Timestamp(fn(r[1] for r in items)).tz_convert(None) for fn in (min,max))
    dataset = DatasetH(handler=DataHandlerLP.from_df(df), segments={"train": bounds(train), "test": bounds(test)})
    model = LinearModel(estimator="ridge", alpha=1.0, fit_intercept=True)
    model.fit(dataset)
    predictions = model.predict(dataset)
    actual = df.loc[predictions.index, ("label","return60m")].to_numpy()
    pred = predictions.to_numpy()
    baseline = float(np.mean([r[4] for r in train]))
    mae = float(np.mean(np.abs(pred-actual)))
    baseline_mae = float(np.mean(np.abs(baseline-actual)))
    if not all(math.isfinite(x) for x in (mae,baseline_mae)):
        raise ValueError("Non-finite metrics")
    return dict(base, status="RESEARCH_COMPLETE", trainSamples=len(train), testSamples=len(test),
                trainNights=split, testNights=len(dates)-split, holdoutStart=dates[split],
                model="Fixed ridge regression", maePct=round(mae,5), baselineMaePct=round(baseline_mae,5),
                directionAccuracyPct=round(float(np.mean(np.sign(pred)==np.sign(actual)))*100,2),
                beatsBaseline=mae<baseline_mae)

if __name__=="__main__":
    try:
        with contextlib.redirect_stdout(sys.stderr):
            result=evaluate(json.load(sys.stdin))
        print(json.dumps(result, allow_nan=False))
    except Exception:
        print(json.dumps({"engine":"Qlib","status":"ENGINE_ERROR"}))
        sys.exit(1)
