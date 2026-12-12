# Sourced only by the Linux CI job. Never supply cloud credentials.
export BodyPhotos__Endpoint='http://127.0.0.1:55904'
export BodyPhotos__AccessKey='enixlocal'
export BodyPhotos__Bucket="$1"
export BodyPhotos__SecretKey
BodyPhotos__SecretKey="$(cat .local/photos/key)"
status="$(curl --retry 15 --retry-delay 1 --retry-connrefused -sS -o /dev/null -w '%{http_code}' "$BodyPhotos__Endpoint/")"
test "$status" = 403
