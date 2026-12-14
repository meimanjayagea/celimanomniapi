package main

import (
	"bytes"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"go.yaml.in/yaml/v3"
)

func normalizeSpecYAML(node *yaml.Node) {
	if node.Kind == yaml.MappingNode {
		for i := 0; i < len(node.Content); i += 2 {
			key := node.Content[i]
			// OpenAPI uses JSON object keys, including unquoted response codes.
			if key.Kind == yaml.ScalarNode && key.ShortTag() != "!!merge" {
				key.Tag = "!!str"
			}
		}
	}
	if node.Kind == yaml.ScalarNode && node.ShortTag() == "!!timestamp" {
		node.Tag = "!!str"
	}
	for _, child := range node.Content {
		normalizeSpecYAML(child)
	}
}

func yamlMapping(node *yaml.Node) []*yaml.Node {
	if node.Kind == yaml.AliasNode {
		node = node.Alias
	}
	if node.Kind == yaml.MappingNode {
		return node.Content
	}
	return nil
}

func yamlSpecOperationOrder(document *yaml.Node) [][2]string {
	var order [][2]string
	if len(document.Content) == 0 {
		return order
	}
	root := yamlMapping(document.Content[0])
	for i := 0; i < len(root); i += 2 {
		if root[i].Value != "paths" {
			continue
		}
		paths := yamlMapping(root[i+1])
		for j := 0; j < len(paths); j += 2 {
			operations := yamlMapping(paths[j+1])
			for k := 0; k < len(operations); k += 2 {
				order = append(order, [2]string{paths[j].Value, operations[k].Value})
			}
		}
		break
	}
	return order
}

func serveSpecYAML(w http.ResponseWriter, r *http.Request, host, token string) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if r.Header.Get("Origin") != "http://"+host ||
		subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Celi-Token")), []byte(token)) != 1 {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	source, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		var sizeErr *http.MaxBytesError
		if errors.As(err, &sizeErr) {
			http.Error(w, "Ukuran YAML melebihi 2 MiB.", http.StatusRequestEntityTooLarge)
		} else {
			http.Error(w, "Dokumen YAML tidak bisa dibaca.", http.StatusBadRequest)
		}
		return
	}
	decoder := yaml.NewDecoder(bytes.NewReader(source))
	var document yaml.Node
	if err := decoder.Decode(&document); err != nil {
		http.Error(w, "YAML tidak valid: "+err.Error(), http.StatusUnprocessableEntity)
		return
	}
	if decoder.Decode(new(yaml.Node)) != io.EOF {
		http.Error(w, "Gunakan satu dokumen YAML OpenAPI per file.", http.StatusUnprocessableEntity)
		return
	}
	normalizeSpecYAML(&document)
	var spec map[string]any
	if err := document.Decode(&spec); err != nil {
		http.Error(w, "YAML tidak valid: "+err.Error(), http.StatusUnprocessableEntity)
		return
	}
	data, err := json.Marshal(struct {
		Spec  map[string]any `json:"spec"`
		Order [][2]string    `json:"order"`
	}{spec, yamlSpecOperationOrder(&document)})
	if err != nil {
		http.Error(w, "Gunakan nilai YAML yang kompatibel dengan JSON.", http.StatusUnprocessableEntity)
		return
	}
	if len(data) > limit {
		http.Error(w, "Hasil penguraian YAML melebihi 2 MiB.", http.StatusUnprocessableEntity)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Write(data)
}
