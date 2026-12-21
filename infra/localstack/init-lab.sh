#!/bin/sh
set -eu

awslocal sqs create-queue --region ap-south-1 --queue-name opsbridge-lab
awslocal sns create-topic --region ap-south-1 --name opsbridge-lab
