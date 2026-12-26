"""Clients' files at Backblaze B2 (S3 interface). Browsers never get the key: they get links for one file and some days.
Deleting means every version: B2 keeps old ones otherwise, and they count."""
import json, math

PART = 10 * 1024 * 1024; DAYS = 6; LIMIT = 9_500_000_000  # the first 10 GB are free


class Files:
    def __init__(self, c):
        import boto3
        from botocore.config import Config
        self.bucket = c["bucket"]; end = c["endpoint"] if "://" in c["endpoint"] else "https://" + c["endpoint"]; host = end.split("//")[1].split(".")
        self.s3 = boto3.client("s3", endpoint_url=end, aws_access_key_id=c["keyId"], aws_secret_access_key=c["key"], region_name=host[1] if end.endswith(".backblazeb2.com") else "us-east-1",
                               config=Config(signature_version="s3v4", s3={"addressing_style": "path"}, retries={"max_attempts": 4}, request_checksum_calculation="when_required", response_checksum_validation="when_required"))

    @staticmethod
    def missing(e):
        return getattr(e, "response", {}).get("Error", {}).get("Code") in ("NoSuchUpload", "NoSuchKey", "404", "NotFound")

    def allow(self, origins):
        self.s3.put_bucket_cors(Bucket=self.bucket, CORSConfiguration={"CORSRules": [{"AllowedOrigins": origins, "AllowedMethods": ["GET", "HEAD", "PUT"], "AllowedHeaders": ["*"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3600}]})

    def used(self):
        return sum(v["Size"] for p in self.s3.get_paginator("list_object_versions").paginate(Bucket=self.bucket) for v in p.get("Versions", []))

    def begin(self, key, kind, name=None):
        more = {"ContentDisposition": "attachment; filename*=UTF-8''" + name} if name else {}
        return self.s3.create_multipart_upload(Bucket=self.bucket, Key=key, ContentType=kind, **more)["UploadId"]

    def parts(self, key, upload, size):
        return [self.s3.generate_presigned_url("upload_part", {"Bucket": self.bucket, "Key": key, "UploadId": upload, "PartNumber": n + 1}, DAYS * 86400) for n in range(math.ceil(size / PART))]

    def finish(self, key, upload, size):
        """True only when exactly the announced bytes are there."""
        try:
            got = [x for p in self.s3.get_paginator("list_parts").paginate(Bucket=self.bucket, Key=key, UploadId=upload) for x in p.get("Parts", [])]
            if sum(x["Size"] for x in got) != size or len(got) != math.ceil(size / PART): return False
            self.s3.complete_multipart_upload(Bucket=self.bucket, Key=key, UploadId=upload, MultipartUpload={"Parts": [{"PartNumber": x["PartNumber"], "ETag": x["ETag"]} for x in got]})
        except Exception as e:
            if not self.missing(e): raise  # put together a moment ago, before the helper was closed: look at the file itself
        try: return self.s3.head_object(Bucket=self.bucket, Key=key)["ContentLength"] == size
        except Exception as e:
            if self.missing(e): return False
            raise

    def link(self, key):
        return self.s3.generate_presigned_url("get_object", {"Bucket": self.bucket, "Key": key}, DAYS * 86400)

    def get(self, key, path): self.s3.download_file(self.bucket, key, path)

    def put(self, path, key, kind): self.s3.upload_file(path, self.bucket, key, ExtraArgs={"ContentType": kind})

    def wipe(self, start):
        """Every version of everything whose name starts so; uploads that never ended too."""
        for p in self.s3.get_paginator("list_object_versions").paginate(Bucket=self.bucket, Prefix=start):
            for v in p.get("Versions", []) + p.get("DeleteMarkers", []): self.s3.delete_object(Bucket=self.bucket, Key=v["Key"], VersionId=v["VersionId"])
        self.abandon(start)

    def abandon(self, start, before=None):
        for p in self.s3.get_paginator("list_multipart_uploads").paginate(Bucket=self.bucket, Prefix=start):
            for u in p.get("Uploads", []):
                if u["Key"].startswith(start) and (before is None or u["Initiated"] < before): self.s3.abort_multipart_upload(Bucket=self.bucket, Key=u["Key"], UploadId=u["UploadId"])


def load(path):
    if not path.exists(): raise SystemExit("Backblaze is not set up yet. Run:  Start.bat --storage")
    return Files(json.loads(path.read_text(encoding="utf-8")))


def ask(path, endpoint=None, bucket=None):
    """The key is typed here, on this computer, and stays here."""
    from getpass import getpass
    print("From Backblaze (Buckets, Application Keys):")
    c = {"endpoint": endpoint or input("  Endpoint of the bucket (s3....backblazeb2.com): ").strip(), "bucket": bucket or input("  Name of the bucket: ").strip(), "keyId": input("  keyID: ").strip(), "key": getpass("  applicationKey (is not shown while you type or paste): ").strip()}
    f = Files(c); f.used(); path.parent.mkdir(parents=True, exist_ok=True); path.write_text(json.dumps(c), encoding="utf-8")
    print("It works. Saved: " + str(path)); return f
