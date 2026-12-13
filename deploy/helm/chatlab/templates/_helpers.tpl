{{/* Name shared by every object of this release. */}}
{{- define "chatlab.name" -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Labels on every object. */}}
{{- define "chatlab.labels" -}}
app.kubernetes.io/name: chatlab
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}

{{/* Labels that select this release's pods. */}}
{{- define "chatlab.selectorLabels" -}}
app.kubernetes.io/name: chatlab
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
