# -*- coding: utf-8 -*-
"""hithink_upload.py — 把 hithink_pull.mjs 产出的 hithink_live.json 上传到 COS 根目录。

环境变量同 chan_upload.py：COS_SECRET_ID / COS_SECRET_KEY / COS_BUCKET / COS_REGION
"""
import os
import sys
import time

from qcloud_cos import CosConfig, CosS3Client

SECRET_ID = os.environ.get("COS_SECRET_ID", "")
SECRET_KEY = os.environ.get("COS_SECRET_KEY", "")
BUCKET = os.environ.get("COS_BUCKET", "")
REGION = os.environ.get("COS_REGION", "ap-guangzhou")


def main():
    local = os.environ.get("HITHINK_OUT", "hithink_live.json")
    if not os.path.exists(local):
        print("missing output file:", local)
        return 1
    if not SECRET_ID or not SECRET_KEY or not BUCKET:
        print("missing COS env vars, skip upload")
        return 0
    cfg = CosConfig(Region=REGION, SecretId=SECRET_ID, SecretKey=SECRET_KEY, Timeout=120)
    client = CosS3Client(cfg)
    last = None
    for attempt in range(1, 4):
        try:
            client.upload_file(Bucket=BUCKET, LocalFilePath=local, Key="hithink_live.json",
                               ContentType="application/json", EnableMD5=False)
            print("uploaded hithink_live.json", os.path.getsize(local), "B")
            return 0
        except Exception as e:  # noqa: BLE001
            last = e
            print("upload attempt %d failed: %s" % (attempt, e))
            time.sleep(2 * attempt)
    print("upload failed:", last)
    return 1


if __name__ == "__main__":
    sys.exit(main())
